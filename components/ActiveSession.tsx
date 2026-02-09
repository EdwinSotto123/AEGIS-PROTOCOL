import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { ProtocolType, FakeCallerType } from '../types';
import { PROTOCOLS } from '../constants';
import { connectLiveSession, LiveSessionHandle } from '../services/geminiLiveService';
import { CameraService } from '../services/cameraService';
import { SFXEngine } from '../services/sfxEngine';
import { getEnvironmentContext, EnvironmentContext } from '../services/contextEngine';
import { analyzeFrame, buildLiveBriefing, resetSceneMemory, deepAnalyzeFrame, SceneIntelligence } from '../services/visionIntelligence';
import { getFakeCallInstruction, getFakeCallVoice } from '../constants';
import QuickActions from './QuickActions';

interface ActiveSessionProps {
  protocolId: ProtocolType;
  callerType?: FakeCallerType;
  onStop: () => void;
  autoStartCamera?: boolean;
  onAlarm?: () => void;
  contacts?: { name: string; phone: string }[];
}

const ActiveSession: React.FC<ActiveSessionProps> = ({ protocolId, callerType = null, onStop, autoStartCamera = false, onAlarm, contacts = [] }) => {
  const protocol = PROTOCOLS[protocolId];

  // State
  const [timer, setTimer] = useState(0);
  const [phase, setPhase] = useState<'init' | 'connecting' | 'live' | 'speaking' | 'error'>('init');
  const [cameraActive, setCameraActive] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [turnCount, setTurnCount] = useState(0);
  const [reconnectInfo, setReconnectInfo] = useState('');
  const [envContext, setEnvContext] = useState<EnvironmentContext | null>(null);
  const [sceneIntel, setSceneIntel] = useState<SceneIntelligence | null>(null);
  const [analysisCount, setAnalysisCount] = useState(0);
  const [visionActive, setVisionActive] = useState(false);
  const [deepAnalysis, setDeepAnalysis] = useState<string | null>(null);

  // Refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sfxRef = useRef<SFXEngine | null>(null);
  const cameraRef = useRef(new CameraService());
  const videoRef = useRef<HTMLVideoElement>(null);
  const liveRef = useRef<LiveSessionHandle | null>(null);
  const aliveRef = useRef(true);
  const frameIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const contextIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const analysisInProgressRef = useRef(false);

  // Audio playback queue
  const nextPlayTimeRef = useRef(0);
  const isPlayingRef = useRef(false);

  // Timer
  useEffect(() => {
    const t = setInterval(() => setTimer(p => p + 10), 10);
    return () => clearInterval(t);
  }, []);

  const formatTime = (ms: number) => {
    const m = Math.floor(ms / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const cs = Math.floor((ms % 1000) / 10);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
  };

  // Protocol colors
  const colors: Record<string, { accent: string; bg: string; ring: string; glow: string }> = {
    DISPATCH: { accent: 'text-blue-400', bg: 'bg-blue-500', ring: 'border-blue-500', glow: 'rgba(59,130,246,0.12)' },
    OVERWATCH: { accent: 'text-indigo-400', bg: 'bg-indigo-500', ring: 'border-indigo-500', glow: 'rgba(99,102,241,0.12)' },
    K9: { accent: 'text-amber-400', bg: 'bg-amber-500', ring: 'border-amber-500', glow: 'rgba(245,158,11,0.12)' },
    FAMILY: { accent: 'text-emerald-400', bg: 'bg-emerald-500', ring: 'border-emerald-500', glow: 'rgba(16,185,129,0.12)' },
  };
  const c = colors[protocolId] || colors.OVERWATCH;

  // Waveform bars
  const waveBars = useMemo(() =>
    Array.from({ length: 40 }, (_, i) => ({
      speed: 0.35 + (i % 6) * 0.1,
      delay: i * 0.03,
      h: 12 + Math.sin(i * 0.6) * 55 + Math.random() * 28,
    })), []
  );

  // ─── Play PCM audio chunk ──────────────────────────────────────
  const playAudioChunk = useCallback((pcmData: ArrayBuffer) => {
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state === 'closed') return;
    const int16 = new Int16Array(pcmData);
    if (int16.length === 0) return;
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768.0;
    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const now = ctx.currentTime;
    const startTime = Math.max(now, nextPlayTimeRef.current);
    source.start(startTime);
    nextPlayTimeRef.current = startTime + buffer.duration;
    if (!isPlayingRef.current) { isPlayingRef.current = true; setPhase('speaking'); }
    source.onended = () => {
      if (audioCtxRef.current && audioCtxRef.current.currentTime >= nextPlayTimeRef.current - 0.05) {
        isPlayingRef.current = false;
        if (aliveRef.current) setPhase('live');
      }
    };
  }, []);

  const startSFX = useCallback((sfx: SFXEngine) => {
    // For fake calls (FAMILY with callerType), minimize SFX so the voice conversation
    // is clear and not buried under car engines + crowd noise
    if (callerType) {
      sfx.setVolume(0.05); // barely audible ambient only
    }
    sfx.startProtocolSFX(protocolId);
  }, [protocolId, callerType]);

  // ─── AI-First Vision Pipeline (Gemini 3) ────────────────────────
  // Frame → Gemini 3 Flash (vision analysis) → Structured Intel
  // → Protocol briefing → Gemini Live (voice agent)
  // High threats → Gemini 3 Pro (deep reasoning) → Enhanced briefing
  const frameCountRef = useRef(0);

  const processFrameWithAI = useCallback(async (frame: string) => {
    if (analysisInProgressRef.current) return; // skip if previous still running
    analysisInProgressRef.current = true;
    setVisionActive(true);
    try {
      // 1) Fast analysis with Gemini 3 Flash (thinking_level: low)
      const intel = await analyzeFrame(frame, envContext);
      if (!aliveRef.current) return;
      setSceneIntel(intel);
      setAnalysisCount(n => n + 1);

      // 2) Build protocol-specific intelligence briefing
      let briefing = buildLiveBriefing(intel, protocolId, envContext);

      // 3) If HIGH/CRITICAL threat → escalate to Gemini 3 Pro for deep analysis
      if (intel.overallThreat === 'high' || intel.overallThreat === 'critical') {
        const proAnalysis = await deepAnalyzeFrame(frame, envContext, intel);
        if (aliveRef.current) {
          setDeepAnalysis(proAnalysis);
          briefing += `\n\n[ANÁLISIS PROFUNDO — Gemini 3 Pro] ${proAnalysis}`;
        }
      } else {
        setDeepAnalysis(null);
      }

      // 4) Feed processed intel to Live agent as text context
      if (liveRef.current?.isConnected) {
        liveRef.current.sendTextCommand(briefing);
      }
    } catch (e) {
      console.warn('[ActiveSession] Vision analysis failed:', e);
    } finally {
      analysisInProgressRef.current = false;
      setVisionActive(false);
    }
  }, [protocolId, envContext]);

  const startFrameStreaming = useCallback(() => {
    if (frameIntervalRef.current) clearInterval(frameIntervalRef.current);
    frameCountRef.current = 0;
    resetSceneMemory();
    frameIntervalRef.current = setInterval(() => {
      if (!aliveRef.current || !cameraRef.current.isActive) return;
      if (!liveRef.current?.isConnected) return;
      const frame = cameraRef.current.captureFrame();
      if (frame) {
        // Always send raw frame to Live (it can see it as reference)
        liveRef.current.sendVideoFrame(frame);
        frameCountRef.current++;
        // Every 4th frame → full AI vision analysis + briefing
        if (frameCountRef.current % 4 === 0) {
          processFrameWithAI(frame);
        }
      }
    }, 3000);
  }, [processFrameWithAI]);

  const stopFrameStreaming = useCallback(() => {
    if (frameIntervalRef.current) { clearInterval(frameIntervalRef.current); frameIntervalRef.current = null; }
  }, []);

  // ─── Periodic context updates (every 30s) ──────────────────────
  useEffect(() => {
    const updateContext = async () => {
      try {
        const ctx = await getEnvironmentContext();
        setEnvContext(ctx);
        // Inject context silently into live session
        if (liveRef.current?.isConnected) {
          liveRef.current.sendContextUpdate(ctx.aiContextPrompt);
        }
      } catch (e) {
        console.warn('[ActiveSession] Context update failed:', e);
      }
    };
    updateContext();
    contextIntervalRef.current = setInterval(updateContext, 30000);
    return () => { if (contextIntervalRef.current) clearInterval(contextIntervalRef.current); };
  }, []);

  // ─── MAIN LIVE SESSION SETUP ────────────────────────────────────
  useEffect(() => {
    aliveRef.current = true;
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    if (ctx.state === 'suspended') ctx.resume();
    audioCtxRef.current = ctx;
    nextPlayTimeRef.current = 0;

    const sfx = new SFXEngine(ctx);
    sfxRef.current = sfx;
    startSFX(sfx);

    let reconnectAttempt = 0;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;

    const connectSession = async () => {
      if (!aliveRef.current) return;
      setPhase('connecting');
      setReconnectInfo(reconnectAttempt > 0 ? `Intento ${reconnectAttempt}/5...` : '');

      try {
        const handle = await connectLiveSession(
          protocolId,
          getFakeCallVoice(callerType) || protocol.voiceName,
          {
            onAudioChunk: (pcm) => { if (aliveRef.current) playAudioChunk(pcm); },
            onTranscript: (text) => {
              if (aliveRef.current) setTranscript(prev => {
                const combined = prev + text;
                return combined.length > 300 ? combined.slice(-300) : combined;
              });
            },
            onTurnComplete: () => { if (aliveRef.current) setTurnCount(n => n + 1); },
            onInterrupted: () => { nextPlayTimeRef.current = 0; isPlayingRef.current = false; },
            onSetupComplete: () => {
              if (aliveRef.current) {
                setPhase('live');
                reconnectAttempt = 0;
                setReconnectInfo('');
              }
            },
            onConnected: () => {},
            onError: (e) => { console.error('[ActiveSession] Live error:', e); },
            onDisconnected: () => {
              liveRef.current = null;
              stopFrameStreaming();
              if (aliveRef.current && reconnectAttempt < 5) {
                reconnectAttempt++;
                const delay = Math.min(reconnectAttempt * 2000, 8000);
                setPhase('connecting');
                setReconnectInfo(`Reconectando ${reconnectAttempt}/5...`);
                reconnectTimeout = setTimeout(connectSession, delay);
              } else if (aliveRef.current) {
                setPhase('error');
                setReconnectInfo('Máximo de reconexiones alcanzado');
              }
            },
          },
          callerType
        );

        if (!aliveRef.current) { handle.close(); return; }
        liveRef.current = handle;

        // Wait for connection to be fully ready, then send dynamic activation
        const activationWait = setInterval(async () => {
          if (!aliveRef.current) { clearInterval(activationWait); return; }
          if (handle.isConnected) {
            clearInterval(activationWait);

            // Get fresh context for activation prompt
            let ctxPrompt = '';
            try {
              const envCtx = await getEnvironmentContext();
              setEnvContext(envCtx);
              ctxPrompt = envCtx.aiContextPrompt;
            } catch {}

            // Build activation based on whether this is a fake call or regular protocol
            const isFakeCall = !!callerType;
            const activationText = isFakeCall
              ? `[LLAMADA EN CURSO] Estás en una LLAMADA TELEFÓNICA con tu ${callerType === 'mama' ? 'hijo/hija' : callerType === 'papa' ? 'hijo/hija' : 'ciudadano'}. ${ctxPrompt}\n\nEsto es BIDIRECCIONAL: el usuario va a HABLAR contigo por el micrófono como si fuera una llamada real. ESCUCHA lo que dice y RESPONDE naturalmente. Empieza la conversación YA — pregunta dónde está, cómo está, qué ve. Si hay contexto de peligro, REACCIONA con urgencia. HABLA EN ESPAÑOL. GO NOW.`
              : `[ACTIVATION] Session is LIVE. You are ON. ${ctxPrompt}\n\nBegin your role IMMEDIATELY with maximum intensity. REACT to the real environment: the time, location, darkness level, risk factors described above. If you see a camera feed, describe what you see and react aggressively. CRITICAL: 1) NEVER repeat yourself. 2) Reference the REAL location and time. 3) Mention specific visual details. 4) Adapt intensity to the risk level. GO NOW.`;

            handle.sendTextCommand(activationText);

            // Auto-start camera
            if (videoRef.current && !cameraRef.current.isActive) {
              cameraRef.current.start(videoRef.current).then((ok) => {
                if (ok && aliveRef.current) {
                  setCameraActive(true);
                  startFrameStreaming();
                  if (handle.isConnected) {
                    handle.sendTextCommand(
                      '[CAMERA ACTIVE] Video feed en vivo. Describe lo que VES AHORA. Personas, ropa, posiciones, ambiente, iluminación. REACCIONA.'
                    );
                  }
                }
              });
            } else if (cameraRef.current.isActive) {
              startFrameStreaming();
            }
          }
        }, 200);
        setTimeout(() => clearInterval(activationWait), 10000);

      } catch (e) {
        console.error('[ActiveSession] Connection failed:', e);
        if (aliveRef.current && reconnectAttempt < 5) {
          reconnectAttempt++;
          const delay = Math.min(reconnectAttempt * 2000, 8000);
          setPhase('connecting');
          setReconnectInfo(`Falló. Reintentando ${reconnectAttempt}/5...`);
          reconnectTimeout = setTimeout(connectSession, delay);
        } else if (aliveRef.current) {
          setPhase('error');
          setReconnectInfo('No se pudo conectar a Gemini Live');
        }
      }
    };

    connectSession();

    return () => {
      aliveRef.current = false;
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      stopFrameStreaming();
      sfx.stopAll();
      liveRef.current?.close();
      liveRef.current = null;
      cameraRef.current.stop();
      try { ctx.close(); } catch {}
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [protocolId]);

  // Camera toggle
  const toggleCamera = async () => {
    if (cameraActive) {
      stopFrameStreaming();
      cameraRef.current.stop();
      setCameraActive(false);
      setTranscript('');
    } else if (videoRef.current) {
      const ok = await cameraRef.current.start(videoRef.current);
      if (ok) {
        setCameraActive(true);
        startFrameStreaming();
        if (liveRef.current?.isConnected) {
          liveRef.current.sendTextCommand('Camera activada. Describe lo que ves. Reacciona.');
        }
      }
    }
  };

  // Dynamic nudge with vision intelligence
  const nudgeAI = () => {
    if (!liveRef.current?.isConnected) return;
    // If camera is active, do a full vision analysis
    if (cameraRef.current.isActive) {
      const frame = cameraRef.current.captureFrame();
      if (frame) { processFrameWithAI(frame); return; }
    }
    // Fallback: send context-only update
    if (envContext) {
      liveRef.current.sendTextCommand(
        `[CONTEXT UPDATE] ${envContext.aiContextPrompt}\nNo hay video disponible. Continúa en personaje con la información de contexto.`
      );
    }
  };

  const handleStop = () => {
    aliveRef.current = false;
    stopFrameStreaming();
    cameraRef.current.stop();
    liveRef.current?.close();
    onStop();
  };

  const phaseLabel = {
    init: 'Inicializando...',
    connecting: reconnectInfo || 'Conectando a Gemini Live...',
    live: 'En vivo — Escuchando',
    speaking: 'En vivo — Hablando',
    error: reconnectInfo || 'Conexión fallida',
  }[phase];

  return (
    <div className="fixed inset-0 z-[9999] bg-zinc-950 flex flex-col min-h-[100dvh] fade-in">
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[50vw] h-[50vw] rounded-full blur-[80px] opacity-30 pointer-events-none" style={{ background: `radial-gradient(circle, ${c.glow} 0%, transparent 70%)` }} />

      {/* Header */}
      <div className="relative z-10 px-5 pt-5 pb-3 safe-top">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${phase === 'error' ? 'bg-red-500' : c.bg} ${phase === 'speaking' ? 'pulse-dot' : ''}`} />
            <span className={`text-[11px] font-semibold tracking-wide ${phase === 'error' ? 'text-red-400' : c.accent}`}>
              {phase === 'speaking' ? 'HABLANDO' : phase === 'live' ? 'EN VIVO' : phase === 'connecting' ? 'CONECTANDO' : phase === 'error' ? 'DESCONECTADO' : 'INIT'}
            </span>
            {(phase === 'live' || phase === 'speaking') && (
              <span className="text-[9px] font-medium text-zinc-500 bg-zinc-800/60 px-1.5 py-0.5 rounded">GEMINI LIVE</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={toggleCamera}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-medium transition-all ${cameraActive ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 'bg-zinc-800 text-zinc-400 border border-zinc-700/50'}`}
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z" />
              </svg>
              {cameraActive ? 'CAM ON' : 'CAM'}
            </button>
            <span className="font-mono text-base text-zinc-200 font-semibold tabular-nums tracking-wider">{formatTime(timer)}</span>
          </div>
        </div>
        <h2 className="text-xl font-bold text-zinc-100 leading-tight">{protocol.label}</h2>
        <p className="text-xs text-zinc-500 mt-0.5">{phaseLabel}</p>
      </div>

      {/* Context bar */}
      {envContext && (phase === 'live' || phase === 'speaking') && (
        <div className="px-5 pb-2 fade-in">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <div className={`flex items-center gap-1 px-2 py-1 rounded-md text-[9px] font-medium border ${
              envContext.riskLevel === 'critical' ? 'bg-red-500/10 text-red-400 border-red-500/20' :
              envContext.riskLevel === 'high' ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
              envContext.riskLevel === 'moderate' ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20' :
              'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
            }`}>
              ⚡ {envContext.riskLevel.toUpperCase()} {envContext.riskScore}
            </div>
            <div className="flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800/60 text-[9px] text-zinc-400 border border-zinc-700/30 whitespace-nowrap">
              📍 {envContext.locationInfo?.neighborhood || envContext.locationInfo?.street || 'GPS...'}
            </div>
            <div className="flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800/60 text-[9px] text-zinc-400 border border-zinc-700/30">
              {envContext.isDark ? '🌙' : '☀️'} {envContext.timeOfDay}
            </div>
            {envContext.battery !== null && (
              <div className="flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800/60 text-[9px] text-zinc-400 border border-zinc-700/30">
                🔋 {envContext.battery}%
              </div>
            )}
          </div>
        </div>
      )}

      {/* Single persistent video element — always mounted to preserve stream */}
      <video
        ref={videoRef}
        className={cameraActive ? 'hidden' : 'hidden'}
        playsInline muted
        style={{ position: 'absolute', width: 0, height: 0, opacity: 0, pointerEvents: 'none' }}
      />

      {/* Camera Preview + Vision Intelligence */}
      {cameraActive && (
        <div className="px-5 pb-3 fade-in space-y-2">
          <div className="flex gap-3 items-start">
            <div className="relative w-28 h-20 rounded-xl overflow-hidden border border-zinc-700/50 bg-zinc-900 flex-shrink-0">
              <CameraPreview srcStream={cameraRef.current.getStream()} />
              <div className="absolute top-1 left-1 flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-600/80 backdrop-blur-sm">
                <div className="w-1.5 h-1.5 rounded-full bg-white pulse-dot" />
                <span className="text-[8px] font-bold text-white">REC</span>
              </div>
              {visionActive && (
                <div className="absolute bottom-1 right-1 flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-600/80 backdrop-blur-sm">
                  <span className="text-[7px] font-bold text-white">🔍 AI</span>
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              {sceneIntel ? (
                <div>
                  <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                    <span className="text-[10px] font-medium text-cyan-400">🧠 Gemini 3 Flash</span>
                    <span className={`text-[8px] px-1.5 py-0.5 rounded font-bold ${
                      sceneIntel.overallThreat === 'critical' || sceneIntel.overallThreat === 'high' ? 'bg-red-500/20 text-red-400' :
                      sceneIntel.overallThreat === 'medium' ? 'bg-amber-500/20 text-amber-400' :
                      'bg-emerald-500/20 text-emerald-400'
                    }`}>
                      {sceneIntel.overallThreat.toUpperCase()}
                    </span>
                    {sceneIntel.personCount > 0 && (
                      <span className="text-[8px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 font-bold">
                        👤 {sceneIntel.personCount}
                      </span>
                    )}
                    {deepAnalysis && (
                      <span className="text-[8px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-400 font-bold">PRO</span>
                    )}
                  </div>
                  <p className="text-[10px] text-zinc-400 leading-relaxed line-clamp-2">{sceneIntel.summary}</p>
                  {sceneIntel.persons.length > 0 && (
                    <p className="text-[9px] text-zinc-500 mt-0.5 line-clamp-1">
                      {sceneIntel.persons.map(p => `${p.description} (${p.position})`).join(' · ')}
                    </p>
                  )}
                </div>
              ) : transcript ? (
                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    <svg className="w-3 h-3 text-indigo-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
                    </svg>
                    <span className="text-[10px] font-medium text-indigo-400">Transcripción en vivo</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed line-clamp-3">{transcript}</p>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-zinc-500">Esperando análisis de Vision AI...</span>
                </div>
              )}
            </div>
          </div>
          {/* Deep analysis alert (Gemini 3 Pro) */}
          {deepAnalysis && (
            <div className="px-2.5 py-1.5 rounded-lg bg-purple-500/5 border border-purple-500/15">
              <div className="flex items-center gap-1 mb-0.5">
                <span className="text-[8px] font-bold text-purple-400">🔬 GEMINI 3 PRO — ANÁLISIS PROFUNDO</span>
              </div>
              <p className="text-[9px] text-purple-300/80 leading-relaxed line-clamp-3">{deepAnalysis}</p>
            </div>
          )}
          {/* Scene changes alert */}
          {sceneIntel?.sceneChanged && sceneIntel.changes.length > 0 && (
            <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/5 border border-amber-500/15">
              <p className="text-[9px] text-amber-400 font-medium">
                ⚠️ {sceneIntel.changes.slice(0, 2).join(' · ')}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Center */}
      <div className="flex-1 flex flex-col items-center justify-center px-5 relative">
        {phase === 'init' || phase === 'connecting' ? (
          <div className="text-center fade-in">
            <div className={`w-10 h-10 mx-auto mb-4 border-2 ${c.ring} border-t-transparent rounded-full animate-spin`} />
            <p className="text-sm font-medium text-zinc-300">{phase === 'connecting' ? 'Conectando a Gemini Live...' : 'Inicializando...'}</p>
            <p className="text-xs text-zinc-600 mt-1">{reconnectInfo || 'Sesión de streaming en tiempo real'}</p>
          </div>
        ) : phase === 'error' ? (
          <div className="text-center fade-in space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center">
              <svg className="w-6 h-6 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
              </svg>
            </div>
            <div>
              <p className="text-sm font-medium text-zinc-300">Conexión fallida</p>
              <p className="text-xs text-zinc-500 mt-1">{reconnectInfo || 'Verifica tu API key'}</p>
            </div>
          </div>
        ) : (
          <div className="w-full max-w-xs space-y-5 fade-in">
            <div className="flex justify-center">
              <div className="relative">
                <div className={`absolute inset-0 rounded-2xl ${c.bg} opacity-10 blur-xl scale-150`} />
                <div className="relative w-18 h-18 rounded-2xl bg-zinc-900 border border-zinc-800/50 flex items-center justify-center" style={{ width: 72, height: 72 }}>
                  <span className="text-4xl">{protocol.icon}</span>
                </div>
              </div>
            </div>

            <div className="h-14 flex items-center justify-center gap-[1.5px]">
              {waveBars.map((bar, i) => (
                <div
                  key={i}
                  className={`w-[2px] rounded-full ${c.bg} waveform-bar`}
                  style={{ '--speed': `${bar.speed}s`, '--delay': `${bar.delay}s`, height: `${bar.h}%`, opacity: phase === 'speaking' ? 0.35 + (i % 3) * 0.15 : 0.08, transition: 'opacity 0.5s' } as React.CSSProperties}
                />
              ))}
            </div>

            <div className="space-y-1.5">
              <StatusRow label="Gemini Live" value={phase === 'speaking' ? 'Hablando' : 'Conectado'} dotColor={c.bg} valueColor={c.accent} />
              <StatusRow label="Vision AI" value={visionActive ? 'G3 Flash analizando...' : analysisCount > 0 ? `${analysisCount} análisis` : 'Esperando'} dotColor={visionActive ? 'bg-cyan-400' : analysisCount > 0 ? 'bg-cyan-400' : 'bg-zinc-500'} valueColor={visionActive ? 'text-cyan-400' : analysisCount > 0 ? 'text-cyan-400' : 'text-zinc-500'} />
              {sceneIntel && (
                <>
                  <StatusRow
                    label="Personas"
                    value={sceneIntel.personCount > 0 ? `${sceneIntel.personCount} detectada(s)` : 'Sin personas'}
                    dotColor={sceneIntel.personCount > 0 ? 'bg-amber-400' : 'bg-emerald-400'}
                    valueColor={sceneIntel.personCount > 0 ? 'text-amber-400' : 'text-emerald-400'}
                  />
                  <StatusRow
                    label="Amenaza"
                    value={sceneIntel.overallThreat.toUpperCase()}
                    dotColor={
                      sceneIntel.overallThreat === 'critical' || sceneIntel.overallThreat === 'high' ? 'bg-red-400' :
                      sceneIntel.overallThreat === 'medium' ? 'bg-amber-400' :
                      sceneIntel.overallThreat === 'low' ? 'bg-yellow-400' : 'bg-emerald-400'
                    }
                    valueColor={
                      sceneIntel.overallThreat === 'critical' || sceneIntel.overallThreat === 'high' ? 'text-red-400' :
                      sceneIntel.overallThreat === 'medium' ? 'text-amber-400' :
                      sceneIntel.overallThreat === 'low' ? 'text-yellow-400' : 'text-emerald-400'
                    }
                  />
                </>
              )}
              <StatusRow label="SFX" value="Activo" dotColor="bg-orange-400" valueColor="text-orange-400" />
              {cameraActive && <StatusRow label="Cámara → IA" value="Streaming" dotColor="bg-red-400" valueColor="text-red-400" />}
              {envContext && <StatusRow label="Contexto" value={`${envContext.riskLevel} · ${envContext.timeOfDay}`} dotColor={envContext.riskScore > 40 ? 'bg-red-400' : 'bg-emerald-400'} valueColor={envContext.riskScore > 40 ? 'text-red-400' : 'text-emerald-400'} />}
              <StatusRow label="Turnos" value={`#${turnCount}`} dotColor="bg-zinc-500" valueColor="text-zinc-400" />
            </div>

            <button
              onClick={nudgeAI}
              disabled={!liveRef.current?.isConnected}
              className="w-full py-2.5 bg-zinc-800/60 text-zinc-300 rounded-xl text-xs font-medium border border-zinc-700/40 active:scale-[0.97] transition-transform flex items-center justify-center gap-2 disabled:opacity-30"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
              </svg>
              {cameraActive ? '🧠 Analizar Escena' : 'Actualizar Contexto'}
            </button>
          </div>
        )}
      </div>

      {/* Quick Actions */}
      {(phase === 'live' || phase === 'speaking') && (
        <QuickActions onAlarm={() => onAlarm?.()} contacts={contacts} userName="Usuario Aegis" />
      )}

      {/* Footer */}
      <div className="relative z-10 px-5 pb-5 safe-bottom">
        <button
          onClick={handleStop}
          className="w-full py-3.5 bg-red-500/10 text-red-400 rounded-xl font-semibold text-sm border border-red-500/15 active:scale-[0.97] transition-transform flex items-center justify-center gap-2"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5.636 5.636a9 9 0 1012.728 0M12 3v9" />
          </svg>
          Terminar Sesión
        </button>
      </div>
    </div>
  );
};

/** Separate component that gets its own video element and attaches the stream */
const CameraPreview: React.FC<{ srcStream: MediaStream | null }> = ({ srcStream }) => {
  const previewRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (previewRef.current && srcStream) {
      previewRef.current.srcObject = srcStream;
      previewRef.current.play().catch(() => {});
    }
  }, [srcStream]);
  return <video ref={previewRef} className="w-full h-full object-cover" playsInline muted />;
};

const StatusRow: React.FC<{ label: string; value: string; dotColor: string; valueColor: string }> = ({ label, value, dotColor, valueColor }) => (
  <div className="flex items-center justify-between py-2 px-3.5 bg-zinc-900/60 rounded-xl border border-zinc-800/40">
    <div className="flex items-center gap-2">
      <div className={`w-1.5 h-1.5 rounded-full ${dotColor} pulse-dot`} />
      <span className="text-xs font-medium text-zinc-400">{label}</span>
    </div>
    <span className={`text-xs font-semibold ${valueColor}`}>{value}</span>
  </div>
);

export default ActiveSession;
