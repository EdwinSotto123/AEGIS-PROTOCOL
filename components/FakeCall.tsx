import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ProtocolType } from '../types';

interface FakeCallProps {
  /** Who's "calling" */
  caller: 'mama' | 'papa' | 'policia';
  /** When user answers, optionally start a protocol */
  onAnswer: (protocolId?: ProtocolType) => void;
  /** When user declines */
  onDecline: () => void;
}

const CALLERS = {
  mama: {
    name: 'Mom',
    avatar: '👩',
    subtitle: 'Mobile',
    ringColor: 'from-emerald-600 to-emerald-800',
    answerProtocol: ProtocolType.FAMILY,
  },
  papa: {
    name: 'Dad',
    avatar: '👨',
    subtitle: 'Mobile',
    ringColor: 'from-blue-600 to-blue-800',
    answerProtocol: ProtocolType.FAMILY,
  },
  policia: {
    name: 'National Police',
    avatar: '👮',
    subtitle: '105 - Emergency',
    ringColor: 'from-red-600 to-red-800',
    answerProtocol: ProtocolType.DISPATCH,
  },
};

const FakeCall: React.FC<FakeCallProps> = ({ caller, onAnswer, onDecline }) => {
  const info = CALLERS[caller];
  const [ringTime, setRingTime] = useState(0);
  const [answered, setAnswered] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Ring vibration pattern
  useEffect(() => {
    if (answered) return;
    const pattern = () => {
      if ('vibrate' in navigator) {
        navigator.vibrate([800, 400, 800, 400]);
      }
    };
    pattern();
    const interval = setInterval(pattern, 2400);
    return () => {
      clearInterval(interval);
      if ('vibrate' in navigator) navigator.vibrate(0);
    };
  }, [answered]);

  // Ring timer
  useEffect(() => {
    if (answered) return;
    const t = setInterval(() => setRingTime(p => p + 1), 1000);
    return () => clearInterval(t);
  }, [answered]);

  // Try to play ringtone audio
  useEffect(() => {
    try {
      // Use a simple oscillator-based ringtone
      const ctx = new AudioContext();
      let alive = true;

      const ring = () => {
        if (!alive || answered) return;
        // Classic phone ring pattern: two tones
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();
        
        osc1.type = 'sine';
        osc1.frequency.value = 440;
        osc2.type = 'sine';
        osc2.frequency.value = 480;
        gain.gain.value = 0.15;

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);

        const now = ctx.currentTime;
        // Ring for 1s, silence 2s, repeat
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.setValueAtTime(0.15, now + 0.4);
        gain.gain.setValueAtTime(0, now + 0.5);
        gain.gain.setValueAtTime(0.15, now + 0.7);
        gain.gain.setValueAtTime(0, now + 1.0);

        osc1.start(now);
        osc1.stop(now + 1.0);
        osc2.start(now);
        osc2.stop(now + 1.0);

        osc1.onended = () => { osc1.disconnect(); osc2.disconnect(); gain.disconnect(); };
        
        setTimeout(() => { if (alive && !answered) ring(); }, 3000);
      };

      ring();

      return () => { 
        alive = false; 
        try { ctx.close(); } catch {} 
      };
    } catch {}
  }, [answered]);

  const handleAnswer = useCallback(() => {
    setAnswered(true);
    if ('vibrate' in navigator) navigator.vibrate(0);
    // Brief delay then trigger protocol
    setTimeout(() => {
      onAnswer(info.answerProtocol);
    }, 600);
  }, [onAnswer, info.answerProtocol]);

  const handleDecline = useCallback(() => {
    if ('vibrate' in navigator) navigator.vibrate(0);
    onDecline();
  }, [onDecline]);

  if (answered) {
    return (
      <div className="fixed inset-0 z-[10001] bg-zinc-950 flex flex-col items-center justify-center">
        <div className="text-6xl mb-4">{info.avatar}</div>
        <h2 className="text-xl font-bold text-white mb-1">{info.name}</h2>
        <div className="flex items-center gap-2 text-emerald-400 text-sm">
          <div className="w-2 h-2 rounded-full bg-emerald-400 pulse-dot" />
          Connecting...
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[10001] flex flex-col" style={{ background: 'linear-gradient(180deg, #1a1a2e 0%, #0a0a15 100%)' }}>
      {/* Pulsing ring animation */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="w-40 h-40 rounded-full border-2 border-white/10 animate-ping absolute inset-0" style={{ animationDuration: '2s' }} />
        <div className="w-48 h-48 rounded-full border border-white/5 animate-ping absolute -inset-4" style={{ animationDuration: '2.5s' }} />
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col items-center justify-center px-8">
        {/* Avatar */}
        <div className={`w-24 h-24 rounded-full bg-gradient-to-b ${info.ringColor} flex items-center justify-center mb-6 shadow-2xl`}>
          <span className="text-5xl">{info.avatar}</span>
        </div>

        {/* Caller info */}
        <h1 className="text-3xl font-bold text-white mb-1">{info.name}</h1>
        <p className="text-zinc-400 text-sm mb-2">{info.subtitle}</p>
        <p className="text-zinc-500 text-xs">Incoming call · {ringTime}s</p>
      </div>

      {/* Action buttons */}
      <div className="px-8 pb-12 safe-bottom">
        <div className="flex items-center justify-between max-w-xs mx-auto">
          {/* Decline */}
          <div className="flex flex-col items-center gap-2">
            <button
              onClick={handleDecline}
              className="w-16 h-16 rounded-full bg-red-500 flex items-center justify-center shadow-lg shadow-red-500/30 active:scale-90 transition-transform"
            >
              <svg className="w-7 h-7 text-white rotate-[135deg]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
              </svg>
            </button>
            <span className="text-xs text-zinc-500">Decline</span>
          </div>

          {/* Answer */}
          <div className="flex flex-col items-center gap-2">
            <button
              onClick={handleAnswer}
              className="w-16 h-16 rounded-full bg-emerald-500 flex items-center justify-center shadow-lg shadow-emerald-500/30 active:scale-90 transition-transform ring-answer-pulse"
            >
              <svg className="w-7 h-7 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
              </svg>
            </button>
            <span className="text-xs text-zinc-500">Answer</span>
          </div>
        </div>

        {/* Swipe hint */}
        <p className="text-center text-[10px] text-zinc-600 mt-6">
          Answering activates deterrence protocol
        </p>
      </div>
    </div>
  );
};

export default FakeCall;
