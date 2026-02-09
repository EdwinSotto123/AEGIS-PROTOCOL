import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ProtocolType, AppView, FakeCallerType } from './types';
import { PROTOCOLS } from './constants';
import Navigation from './components/Navigation';
import ThreatRadar from './components/ThreatRadar';
import ActiveSession from './components/ActiveSession';
import EvidencePanel from './components/EvidencePanel';
import ProfilePanel from './components/ProfilePanel';
import FakeCall from './components/FakeCall';
import LoudAlarm from './components/LoudAlarm';
import { triggerFullSOS, callNumber, shareLocationToAll } from './services/emergencyActions';
import { startLocationWatch, stopLocationWatch, getEnvironmentContext, EnvironmentContext } from './services/contextEngine';
import { getZoneIntelligence, ZoneIntelligence, PatrolUnit, PoliceStation } from './services/crimeDataService';

const App: React.FC = () => {
  const [view, setView] = useState<AppView>(AppView.HOME);
  const [activeProtocol, setActiveProtocol] = useState<ProtocolType | null>(null);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [voiceAllowed, setVoiceAllowed] = useState(true);
  const [panicActive, setPanicActive] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());

  // Config states
  const [wakeWord] = useState('CÓDIGO ROJO');
  const [micSensitivity, setMicSensitivity] = useState(70);
  const [forceMaxVolume, setForceMaxVolume] = useState(true);
  const [backgroundAudio, setBackgroundAudio] = useState(true);
  const [autoCamera, setAutoCamera] = useState(false);

  // FakeCall & Alarm states
  const [fakeCallCaller, setFakeCallCaller] = useState<'mama' | 'papa' | 'policia' | null>(null);
  const [alarmActive, setAlarmActive] = useState(false);
  const [sosTriggered, setSosTriggered] = useState(false);
  const [activeCallerType, setActiveCallerType] = useState<FakeCallerType>(null);

  // Dynamic context state
  const [envCtx, setEnvCtx] = useState<EnvironmentContext | null>(null);
  const [zoneIntel, setZoneIntel] = useState<ZoneIntelligence | null>(null);
  const [nearbyPatrols, setNearbyPatrols] = useState<PatrolUnit[]>([]);
  const [nearbyStations, setNearbyStations] = useState<PoliceStation[]>([]);

  // Emergency contacts — persisted in localStorage
  const [emergencyContacts, setEmergencyContacts] = useState<{ name: string; phone: string }[]>(() => {
    try {
      const saved = localStorage.getItem('aegis_contacts');
      return saved ? JSON.parse(saved) : [
        { name: 'Mom', phone: '+51999888777' },
        { name: 'Dad', phone: '+51999888666' },
      ];
    } catch { return [{ name: 'Mom', phone: '+51999888777' }, { name: 'Dad', phone: '+51999888666' }]; }
  });

  // SOS Slider
  const [sosX, setSosX] = useState(0);
  const [sosDragging, setSosDragging] = useState(false);
  const sosTrackRef = useRef<HTMLDivElement>(null);

  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    const t = setInterval(() => setCurrentTime(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  // ─── Start location watch + periodic context refresh ────────────
  useEffect(() => {
    startLocationWatch();
    let alive = true;
    const refreshContext = async () => {
      try {
        const ctx = await getEnvironmentContext();
        if (alive) setEnvCtx(ctx);
        // Fetch zone intel if we have GPS
        if (ctx.location) {
          const intel = await getZoneIntelligence(ctx.location, ctx.hour);
          if (alive) {
            setZoneIntel(intel);
            setNearbyPatrols(intel.patrols.slice(0, 3));
            setNearbyStations(intel.stations.slice(0, 3));
          }
        }
      } catch (e) { console.warn('[App] Context refresh failed:', e); }
    };
    refreshContext();
    const interval = setInterval(refreshContext, 60000);
    return () => { alive = false; clearInterval(interval); stopLocationWatch(); };
  }, []);

  // Persist contacts to localStorage
  useEffect(() => {
    localStorage.setItem('aegis_contacts', JSON.stringify(emergencyContacts));
  }, [emergencyContacts]);

  const handlePanic = useCallback(async () => {
    if ('vibrate' in navigator) navigator.vibrate([100, 50, 100, 50, 500, 50, 500]);
    setPanicActive(true);
    setSosTriggered(true);
    // 1) Share GPS to all contacts
    try {
      await triggerFullSOS(emergencyContacts, 'Aegis User');
    } catch (e) {
      console.error('[SOS] Error:', e);
    }
    // 2) Log evidence record
    try {
      const { logEvidence } = await import('./components/EvidencePanel');
      logEvidence({
        type: 'SOS',
        timestamp: Date.now(),
        location: envCtx?.locationInfo ? `${envCtx.locationInfo.neighborhood || envCtx.locationInfo.district}, ${envCtx.locationInfo.city}` : 'GPS active',
        lat: envCtx?.location?.lat,
        lng: envCtx?.location?.lng,
        riskLevel: envCtx?.riskLevel || 'unknown',
        riskScore: envCtx?.riskScore || 0,
        hasAudio: true,
        hasVideo: autoCamera,
        duration: 0,
      });
    } catch (e) { console.warn('[SOS] Evidence log failed:', e); }
    // 3) Activate loud alarm after 3s if not cancelled
    setTimeout(() => {
      if (sosTriggered) setAlarmActive(true);
    }, 3000);
    // 4) Auto-start OVERWATCH deterrent protocol after 5s
    setTimeout(() => {
      if (sosTriggered && !activeProtocol) handleProtocolStart(ProtocolType.OVERWATCH);
    }, 5000);
  }, [emergencyContacts, envCtx, autoCamera, sosTriggered, activeProtocol]);

  const toggleVoiceWatch = () => setVoiceAllowed(prev => !prev);

  // Voice recognition
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) { setIsVoiceActive(false); return; }
    if (recognitionRef.current) { try { recognitionRef.current.stop(); } catch (e) { /* */ } }
    if (!voiceAllowed) { setIsVoiceActive(false); return; }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'en-US';
    recognition.onstart = () => setIsVoiceActive(true);
    recognition.onend = () => {
      setIsVoiceActive(false);
      if (voiceAllowed) {
        setTimeout(() => {
          if (recognitionRef.current && voiceAllowed) {
            try { recognition.start(); } catch (e) { /* */ }
          }
        }, 1000);
      }
    };
    recognition.onerror = (event: any) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') setVoiceAllowed(false);
    };
    recognition.onresult = (event: any) => {
      const transcript = event.results[event.results.length - 1][0].transcript.toLowerCase().trim();
      if (transcript.includes('zenith') || transcript.includes('aegis') || (transcript.includes('beacon') && transcript.includes('deploy'))) handlePanic();
    };
    recognitionRef.current = recognition;
    try { recognition.start(); } catch (e) { setIsVoiceActive(false); }
    return () => {
      if (recognitionRef.current) { recognitionRef.current.onend = null; recognitionRef.current.stop(); }
    };
  }, [voiceAllowed, handlePanic]);

  const handleProtocolStart = (protocolId: ProtocolType) => {
    setActiveProtocol(protocolId);
  };

  const stopProtocol = () => {
    setActiveProtocol(null);
  };

  // SOS Slider
  const sosMaxX = () => sosTrackRef.current ? sosTrackRef.current.offsetWidth - 60 : 200;
  const handleSosMove = (clientX: number) => {
    if (!sosDragging || !sosTrackRef.current) return;
    const rect = sosTrackRef.current.getBoundingClientRect();
    setSosX(Math.max(0, Math.min(clientX - rect.left - 26, sosMaxX())));
  };
  const handleSosEnd = () => {
    if (sosX / sosMaxX() >= 0.75) handlePanic();
    setSosX(0);
    setSosDragging(false);
  };

  const protocolColors: Record<string, { bg: string; border: string; text: string }> = {
    DISPATCH: { bg: 'bg-blue-500/8', border: 'border-blue-500/15', text: 'text-blue-400' },
    OVERWATCH: { bg: 'bg-indigo-500/8', border: 'border-indigo-500/15', text: 'text-indigo-400' },
    K9: { bg: 'bg-amber-500/8', border: 'border-amber-500/15', text: 'text-amber-400' },
    FAMILY: { bg: 'bg-emerald-500/8', border: 'border-emerald-500/15', text: 'text-emerald-400' },
  };

  const timeStr = currentTime.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

  // Toggle component
  const Toggle = ({ value, onChange }: { value: boolean; onChange: () => void }) => (
    <button
      onClick={onChange}
      className={`w-10 h-6 rounded-full transition-all duration-300 flex items-center px-0.5 flex-shrink-0 ${value ? 'bg-indigo-500' : 'bg-zinc-700'}`}
    >
      <div className={`w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-300 ${value ? 'translate-x-4' : 'translate-x-0'}`} />
    </button>
  );

  return (
    <div className="min-h-[100dvh] bg-zinc-950 text-zinc-100 flex flex-col relative">

      {/* ============ Emergency Overlay ============ */}
      {panicActive && (
        <div className="fixed inset-0 z-[10000] bg-zinc-950/95 backdrop-blur-sm flex items-center justify-center p-6 emergency-overlay">
          <div className="card p-6 w-full max-w-sm text-center fade-in">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-red-500/15 border-2 border-red-500/30 flex items-center justify-center animate-pulse">
              <span className="text-3xl">🚨</span>
            </div>
            <h2 className="text-xl font-black text-red-400 mb-1 tracking-wide">SOS ACTIVATED</h2>
            <p className="text-sm text-zinc-500 mb-4">Emergency protocol executing</p>
            <div className="space-y-1.5">
              {[
                { label: '📍 GPS', value: 'Sent to contacts', color: 'text-emerald-400', dot: 'bg-emerald-400' },
                { label: '🎤 Audio', value: 'Recording evidence', color: 'text-red-400', dot: 'bg-red-400' },
                { label: '☁️ Cloud', value: 'Streaming to cloud', color: 'text-blue-400', dot: 'bg-blue-400' },
                { label: '👥 Contacts', value: 'WhatsApp alerted', color: 'text-amber-400', dot: 'bg-amber-400' },
                { label: '🚨 Alarm', value: 'Activating in 3s...', color: 'text-red-400', dot: 'bg-red-400' },
                { label: '🔭 Overwatch', value: 'Deterrence in 5s...', color: 'text-indigo-400', dot: 'bg-indigo-400' },
              ].map(s => (
                <div key={s.label} className="flex items-center justify-between py-2 px-3 bg-zinc-800/50 rounded-lg">
                  <span className="text-xs text-zinc-400">{s.label}</span>
                  <div className="flex items-center gap-1.5">
                    <div className={`w-1.5 h-1.5 rounded-full ${s.dot} pulse-dot`} />
                    <span className={`text-xs font-medium ${s.color}`}>{s.value}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Quick action buttons inside SOS overlay */}
            <div className="grid grid-cols-2 gap-2 mt-4">
              <button
                onClick={() => { setAlarmActive(true); }}
                className="py-2.5 bg-red-500/10 text-red-400 rounded-xl text-xs font-bold border border-red-500/20 active:scale-95 transition-transform"
              >
                🔊 Alarm NOW
              </button>
              <button
                onClick={() => { handleProtocolStart(ProtocolType.OVERWATCH); setPanicActive(false); }}
                className="py-2.5 bg-indigo-500/10 text-indigo-400 rounded-xl text-xs font-bold border border-indigo-500/20 active:scale-95 transition-transform"
              >
                🔭 Overwatch NOW
              </button>
              <button
                onClick={() => callNumber('105')}
                className="py-2.5 bg-amber-500/10 text-amber-400 rounded-xl text-xs font-bold border border-amber-500/20 active:scale-95 transition-transform"
              >
                📞 Call 105
              </button>
              <button
                onClick={async () => { await shareLocationToAll(emergencyContacts, 'Aegis User'); }}
                className="py-2.5 bg-emerald-500/10 text-emerald-400 rounded-xl text-xs font-bold border border-emerald-500/20 active:scale-95 transition-transform"
              >
                📍 Re-send GPS
              </button>
            </div>

            <button
              onClick={() => { setPanicActive(false); setSosTriggered(false); }}
              className="mt-4 w-full py-2.5 bg-zinc-800 text-zinc-400 rounded-xl text-xs font-medium border border-zinc-700/50"
            >
              ✕ Cancel SOS
            </button>
          </div>
        </div>
      )}

      {/* ============ Fake Incoming Call ============ */}
      {fakeCallCaller && (
        <FakeCall
          caller={fakeCallCaller}
          onAnswer={(protocolId) => {
            const callerWas = fakeCallCaller;
            setFakeCallCaller(null);
            if (protocolId) {
              setActiveCallerType(callerWas);
              handleProtocolStart(protocolId);
            }
          }}
          onDecline={() => setFakeCallCaller(null)}
        />
      )}

      {/* ============ Loud Alarm ============ */}
      <LoudAlarm active={alarmActive} onStop={() => setAlarmActive(false)} />

      {/* ============ Active Session Overlay ============ */}
      {activeProtocol && (
        <ActiveSession
          protocolId={activeProtocol}
          callerType={activeCallerType}
          onStop={() => { stopProtocol(); setActiveCallerType(null); }}
          autoStartCamera={autoCamera}
          onAlarm={() => setAlarmActive(true)}
          contacts={emergencyContacts}
        />
      )}

      {/* ============ Main Content ============ */}
      <main className="flex-1 overflow-y-auto no-scrollbar pb-20 safe-top">

        {/* ===== HOME ===== */}
        {view === AppView.HOME && (
          <div className="px-4 pt-4 space-y-4">

            {/* Header — Dynamic */}
            <div className="flex items-center justify-between fade-in">
              <div>
                <h1 className="text-xl font-bold text-zinc-100">{envCtx?.greeting || 'Aegis Protocol'}</h1>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {envCtx?.locationInfo
                    ? `📍 ${envCtx.locationInfo.neighborhood || envCtx.locationInfo.district}, ${envCtx.locationInfo.city}`
                    : timeStr}
                </p>
              </div>
              <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border ${
                envCtx && envCtx.riskScore > 60 ? 'bg-red-500/8 border-red-500/20' :
                envCtx && envCtx.riskScore > 30 ? 'bg-amber-500/8 border-amber-500/20' :
                'bg-emerald-500/8 border-emerald-500/20'
              }`}>
                <div className={`w-1.5 h-1.5 rounded-full pulse-dot ${
                  envCtx && envCtx.riskScore > 60 ? 'bg-red-400' :
                  envCtx && envCtx.riskScore > 30 ? 'bg-amber-400' :
                  'bg-emerald-400'
                }`} />
                <span className={`text-[10px] font-medium ${
                  envCtx && envCtx.riskScore > 60 ? 'text-red-400' :
                  envCtx && envCtx.riskScore > 30 ? 'text-amber-400' :
                  'text-emerald-400'
                }`}>{envCtx ? `${envCtx.riskLevel.toUpperCase()} ${envCtx.riskScore}` : 'Armed'}</span>
              </div>
            </div>

            {/* Status Bar — Dynamic */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar fade-in-d1">
              {[
                { icon: '📡', label: envCtx?.location ? `GPS ±${Math.round(envCtx.location.accuracy)}m` : 'GPS...', active: !!envCtx?.location },
                { icon: '🎤', label: voiceAllowed ? 'Mic On' : 'Mic Off', active: voiceAllowed },
                { icon: envCtx?.isDark ? '🌙' : '☀️', label: envCtx?.timeOfDay || 'Cloud', active: true },
                { icon: '🔋', label: envCtx?.battery !== null ? `${envCtx?.battery}%` : '--', active: (envCtx?.battery ?? 100) > 15 },
                ...(envCtx?.isMoving ? [{ icon: '🚶', label: `${Math.round(envCtx.speed)} km/h`, active: true }] : []),
              ].map((s, i) => (
                <div key={i} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-medium whitespace-nowrap ${
                  s.active ? 'bg-zinc-900 text-zinc-400 border border-zinc-800/40' : 'bg-zinc-900/50 text-zinc-600 border border-zinc-800/20'
                }`}>
                  <span className="text-xs">{s.icon}</span>
                  {s.label}
                </div>
              ))}
            </div>

            {/* Risk Alert Bar (when elevated) */}
            {envCtx && envCtx.riskScore > 35 && (
              <div className={`card p-3 fade-in border ${
                envCtx.riskScore > 60 ? 'border-red-500/20 bg-red-500/5' : 'border-amber-500/20 bg-amber-500/5'
              }`}>
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="text-sm">{envCtx.riskScore > 60 ? '🚨' : '⚠️'}</span>
                  <span className={`text-xs font-semibold ${envCtx.riskScore > 60 ? 'text-red-400' : 'text-amber-400'}`}>
                    Risk {envCtx.riskLevel.toUpperCase()} — {envCtx.riskScore}/100
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {envCtx.riskFactors.map((factor, i) => (
                    <span key={i} className="text-[9px] font-medium text-zinc-400 bg-zinc-800/60 px-2 py-0.5 rounded-full">{factor}</span>
                  ))}
                </div>
              </div>
            )}

            {/* Protocol Grid 2x2 */}
            <div className="fade-in-d2">
              <h3 className="text-sm font-semibold text-zinc-400 mb-2.5">Defense Protocols</h3>
              <div className="grid grid-cols-2 gap-2.5">
                {Object.values(PROTOCOLS).map((p) => {
                  const pc = protocolColors[p.id] || protocolColors.OVERWATCH;
                  return (
                    <button
                      key={p.id}
                      onClick={() => handleProtocolStart(p.id)}
                      className={`relative overflow-hidden rounded-2xl border ${pc.border} ${pc.bg} p-4 flex flex-col h-[120px] transition-all duration-150 active:scale-[0.97]`}
                    >
                      <span className="text-2xl mb-auto">{p.icon}</span>
                      <div>
                        <h3 className="font-semibold text-sm text-zinc-200 leading-tight">{p.label}</h3>
                        <p className={`text-[10px] mt-0.5 ${pc.text} opacity-70`}>{p.subLabel}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* SOS Slider */}
            <div className="fade-in-d3">
              <div
                ref={sosTrackRef}
                className="relative h-14 rounded-2xl bg-zinc-900 border border-red-500/10 overflow-hidden select-none"
                onMouseMove={(e) => handleSosMove(e.clientX)}
                onMouseUp={handleSosEnd}
                onMouseLeave={handleSosEnd}
                onTouchMove={(e) => handleSosMove(e.touches[0].clientX)}
                onTouchEnd={handleSosEnd}
              >
                <div className="absolute inset-0 sos-shimmer pointer-events-none" />
                <div className="absolute inset-y-0 left-0 bg-red-500/5 rounded-2xl" style={{ width: `${sosX + 56}px`, transition: sosDragging ? 'none' : 'width 0.3s ease-out' }} />
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <span className="text-xs font-medium text-zinc-600 tracking-wider" style={{ opacity: Math.max(0, 1 - (sosX / (sosMaxX() || 1)) * 1.5) }}>
                    SLIDE FOR SILENT SOS
                  </span>
                </div>
                <div
                  className="absolute top-1 bottom-1 left-1 w-[52px] rounded-xl bg-red-500 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
                  style={{ transform: `translateX(${sosX}px)`, transition: sosDragging ? 'none' : 'transform 0.3s ease-out' }}
                  onMouseDown={() => setSosDragging(true)}
                  onTouchStart={() => setSosDragging(true)}
                >
                  <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                  </svg>
                </div>
              </div>
            </div>

            {/* Voice Toggle */}
            <div className="card px-4 py-3 flex items-center justify-between fade-in-d4">
              <div className="flex items-center gap-3">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${voiceAllowed ? 'bg-indigo-500/10 border border-indigo-500/15' : 'bg-zinc-800 border border-zinc-700/50'}`}>
                  <svg className={`w-4 h-4 ${voiceAllowed ? 'text-indigo-400' : 'text-zinc-600'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-medium text-zinc-200">Voice Command</p>
                  <p className="text-[11px] text-zinc-500">{voiceAllowed ? '"Zenith, Deploy Beacon"' : 'Disabled'}</p>
                </div>
              </div>
              <Toggle value={voiceAllowed} onChange={toggleVoiceWatch} />
            </div>

            {/* ───── Emergency Quick Actions ───── */}
            <div className="fade-in-d4">
              <h3 className="text-sm font-semibold text-zinc-400 mb-2.5">Emergency Actions</h3>
              
              {/* Quick Call Row */}
              <div className="grid grid-cols-3 gap-2 mb-2.5">
                <button
                  onClick={() => callNumber('+51999888777')}
                  className="card-interactive py-3 flex flex-col items-center gap-1.5"
                >
                  <span className="text-xl">👩</span>
                  <span className="text-[10px] font-semibold text-emerald-400">Call Mom</span>
                </button>
                <button
                  onClick={() => callNumber('+51999888666')}
                  className="card-interactive py-3 flex flex-col items-center gap-1.5"
                >
                  <span className="text-xl">👨</span>
                  <span className="text-[10px] font-semibold text-blue-400">Call Dad</span>
                </button>
                <button
                  onClick={() => callNumber('105')}
                  className="card-interactive py-3 flex flex-col items-center gap-1.5"
                >
                  <span className="text-xl">👮</span>
                  <span className="text-[10px] font-semibold text-red-400">Call 105</span>
                </button>
              </div>

              {/* Fake Call Buttons */}
              <div className="grid grid-cols-3 gap-2 mb-2.5">
                {[
                  { key: 'mama' as const, icon: '📱', label: 'Fake: Mom', color: 'text-emerald-400' },
                  { key: 'papa' as const, icon: '📱', label: 'Fake: Dad', color: 'text-blue-400' },
                  { key: 'policia' as const, icon: '🚔', label: 'Fake: Police', color: 'text-red-400' },
                ].map((fc) => (
                  <button
                    key={fc.key}
                    onClick={() => setFakeCallCaller(fc.key)}
                    className="card-interactive py-3 flex flex-col items-center gap-1.5"
                  >
                    <span className="text-xl">{fc.icon}</span>
                    <span className={`text-[10px] font-semibold ${fc.color}`}>{fc.label}</span>
                  </button>
                ))}
              </div>

              {/* Alarm + Share Location Row */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setAlarmActive(true)}
                  className="card-interactive py-3.5 flex items-center justify-center gap-2 border-amber-500/15 bg-amber-500/5"
                >
                  <span className="text-lg">🚨</span>
                  <span className="text-xs font-semibold text-amber-400">MAX Alarm</span>
                </button>
                <button
                  onClick={async () => {
                    await shareLocationToAll(emergencyContacts, 'Aegis User');
                  }}
                  className="card-interactive py-3.5 flex items-center justify-center gap-2 border-emerald-500/15 bg-emerald-500/5"
                >
                  <span className="text-lg">📍</span>
                  <span className="text-xs font-semibold text-emerald-400">Share GPS</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ===== INTEL ===== */}
        {view === AppView.INTEL && (
          <div className="flex flex-col min-h-[calc(100dvh-4rem)]">
            <div className="px-4 pt-4 pb-3 fade-in">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-xl font-bold text-zinc-100">Tactical Map</h1>
                  <p className="text-xs text-zinc-500 mt-0.5">Real-time intelligence</p>
                </div>
                {zoneIntel && (
                  <div className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border ${
                    zoneIntel.zoneRisk > 60 ? 'bg-red-500/10 text-red-400 border-red-500/20' :
                    zoneIntel.zoneRisk > 30 ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
                    'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  }`}>
                    ZONE {zoneIntel.zoneRisk}/100
                  </div>
                )}
              </div>
            </div>

            {/* Map */}
            <div className="mx-4 rounded-2xl overflow-hidden border border-zinc-800/50 relative fade-in-d1" style={{ height: '45vh' }}>
              <ThreatRadar />
            </div>

            {/* Zone Stats */}
            {zoneIntel && (
              <div className="px-4 mt-3 grid grid-cols-3 gap-2 fade-in-d2">
                <div className="card p-2.5 text-center">
                  <span className="text-lg font-bold text-red-400">{zoneIntel.incidentCount24h}</span>
                  <p className="text-[9px] text-zinc-500 mt-0.5">Incidents 24h</p>
                </div>
                <div className="card p-2.5 text-center">
                  <span className="text-lg font-bold text-blue-400">{zoneIntel.nearestPatrolEta}<span className="text-[10px] text-zinc-500">m</span></span>
                  <p className="text-[9px] text-zinc-500 mt-0.5">Nearest patrol</p>
                </div>
                <div className="card p-2.5 text-center">
                  <span className="text-lg font-bold text-emerald-400">{zoneIntel.nearestStationDist.toFixed(1)}<span className="text-[10px] text-zinc-500">km</span></span>
                  <p className="text-[9px] text-zinc-500 mt-0.5">Police station</p>
                </div>
              </div>
            )}

            {/* Nearby Patrols */}
            {nearbyPatrols.length > 0 && (
              <div className="px-4 mt-3 fade-in-d3">
                <h3 className="text-sm font-semibold text-zinc-400 mb-2">🚔 Nearby Patrols</h3>
                <div className="space-y-2">
                  {nearbyPatrols.map(p => (
                    <div key={p.id} className="card px-3.5 py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className="text-lg">{p.icon}</span>
                        <div>
                          <p className="text-sm font-semibold text-zinc-200">{p.callsign}</p>
                          <p className="text-[10px] text-zinc-500">{p.type === 'car' ? 'Patrol car' : p.type === 'moto' ? 'Motorcycle' : 'On foot'} · {p.status === 'available' ? 'Available' : p.status === 'responding' ? 'Responding' : 'Patrolling'}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-bold text-blue-400">{p.eta ?? '?'}<span className="text-[10px] text-zinc-500"> min</span></span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Nearby Police Stations */}
            {nearbyStations.length > 0 && (
              <div className="px-4 mt-3 pb-4 fade-in-d4">
                <h3 className="text-sm font-semibold text-zinc-400 mb-2">🏛️ Police Stations</h3>
                <div className="space-y-2">
                  {nearbyStations.map((s, i) => (
                    <div key={i} className="card px-3.5 py-2.5 flex items-center justify-between">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-zinc-200 truncate">{s.name}</p>
                        <p className="text-[10px] text-zinc-500">{s.distance.toFixed(2)} km</p>
                      </div>
                      {s.phone && (
                        <button
                          onClick={() => callNumber(s.phone!)}
                          className="ml-2 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 text-[10px] font-semibold border border-emerald-500/15 active:scale-95 transition-transform"
                        >
                          📞 Call
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* AI Safe Route */}
            <div className="px-4 py-3 mt-auto fade-in-d2">
              <button className="w-full py-3 bg-emerald-500/10 text-emerald-400 rounded-xl font-semibold text-sm border border-emerald-500/15 active:scale-[0.97] transition-transform flex items-center justify-center gap-2">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 6.75V15m6-6v8.25m.503 3.498l4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 00-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0z" />
                </svg>
                AI Safe Route
              </button>
            </div>
          </div>
        )}

        {/* ===== CONFIG ===== */}
        {view === AppView.CONFIG && (
          <div className="px-4 pt-4 pb-4 space-y-4">
            <div className="fade-in">
              <h1 className="text-xl font-bold text-zinc-100">Configuration</h1>
              <p className="text-xs text-zinc-500 mt-0.5">Sensor & behavior settings</p>
            </div>

            {/* Wake Word */}
            <div className="fade-in-d1">
              <h3 className="text-sm font-semibold text-zinc-400 mb-2">Panic Wake Word</h3>
              <div className="card px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="text-base">🎤</span>
                  <span className="text-sm font-medium text-zinc-200">"{wakeWord}"</span>
                </div>
                <button className="text-xs font-medium text-indigo-400 px-3 py-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/15">
                  Edit
                </button>
              </div>
            </div>

            {/* Mic Sensitivity */}
            <div className="fade-in-d2">
              <h3 className="text-sm font-semibold text-zinc-400 mb-2">Mic Sensitivity</h3>
              <div className="card px-4 py-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs text-zinc-500">Low</span>
                  <span className="text-xs font-semibold text-zinc-300">{micSensitivity}%</span>
                  <span className="text-xs text-zinc-500">High</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={micSensitivity}
                  onChange={(e) => setMicSensitivity(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>

            {/* Audio Toggles */}
            <div className="fade-in-d3">
              <h3 className="text-sm font-semibold text-zinc-400 mb-2">Audio Behavior</h3>
              <div className="card divide-y divide-zinc-800/40">
                {[
                  { label: 'Force Max Volume', desc: 'Override silent mode on activation', value: forceMaxVolume, set: setForceMaxVolume },
                  { label: 'Background Audio', desc: 'Continue playback when minimized', value: backgroundAudio, set: setBackgroundAudio },
                  { label: 'Auto Camera', desc: 'Enable camera for Gemini Vision', value: autoCamera, set: setAutoCamera },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between px-4 py-3.5">
                    <div className="pr-4">
                      <p className="text-sm font-medium text-zinc-200">{item.label}</p>
                      <p className="text-[11px] text-zinc-500 mt-0.5">{item.desc}</p>
                    </div>
                    <Toggle value={item.value} onChange={() => item.set(!item.value)} />
                  </div>
                ))}
              </div>
            </div>

            {/* Bluetooth Speaker */}
            <div className="fade-in-d4">
              <h3 className="text-sm font-semibold text-zinc-400 mb-2">Bluetooth Speakers</h3>
              <div className="card px-4 py-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/15 flex items-center justify-center">
                      <span className="text-base">🔊</span>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-200">Connect Speaker</p>
                      <p className="text-[11px] text-zinc-500">Bluetooth for max range</p>
                    </div>
                  </div>
                  <button
                    onClick={async () => {
                      try {
                        const nav = navigator as any;
                        if (!nav.bluetooth) { alert('Bluetooth not available in this browser'); return; }
                        const device = await nav.bluetooth.requestDevice({
                          acceptAllDevices: true,
                          optionalServices: ['battery_service'],
                        });
                        console.log('[BT] Connected:', device.name);
                        alert(`✅ Connected to: ${device.name || 'BT Device'}`);
                      } catch (e: any) {
                        if (e.name !== 'NotFoundError') console.error('[BT] Error:', e);
                      }
                    }}
                    className="text-xs font-semibold text-blue-400 px-3 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/15 active:scale-95 transition-transform"
                  >
                    Connect
                  </button>
                </div>
                <p className="text-[10px] text-zinc-600 mt-2 px-1">Connect an external speaker so the alarm and deterrence protocols play at maximum power</p>
              </div>
            </div>

            {/* Voice */}
            <div className="fade-in-d4">
              <h3 className="text-sm font-semibold text-zinc-400 mb-2">Voice Activation</h3>
              <div className="card px-4 py-3.5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-zinc-200">Voice Watch</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">{voiceAllowed ? (isVoiceActive ? 'Listening...' : 'Enabled') : 'Disabled'}</p>
                </div>
                <Toggle value={voiceAllowed} onChange={toggleVoiceWatch} />
              </div>
            </div>

            {/* System */}
            <div className="card divide-y divide-zinc-800/40">
              {[
                { label: 'AI Engine', value: 'Gemini Live Native Audio', color: 'text-indigo-400' },
                { label: 'Voice Model', value: '2.5 Flash Native', color: 'text-zinc-300' },
                { label: 'GPS Accuracy', value: '±3m', color: 'text-emerald-400' },
              ].map((item) => (
                <div key={item.label} className="flex justify-between items-center px-4 py-3">
                  <span className="text-sm text-zinc-400">{item.label}</span>
                  <span className={`text-sm font-medium ${item.color}`}>{item.value}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===== EVIDENCE ===== */}
        {view === AppView.EVIDENCE && <EvidencePanel envContext={envCtx} />}

        {/* ===== PROFILE ===== */}
        {view === AppView.PROFILE && (
          <ProfilePanel
            contacts={emergencyContacts}
            onContactsChange={setEmergencyContacts}
            envContext={envCtx}
          />
        )}

      </main>

      {/* Bottom Navigation */}
      <Navigation currentView={view} setView={setView} />
    </div>
  );
};

export default App;
