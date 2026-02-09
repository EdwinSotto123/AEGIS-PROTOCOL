import React, { useRef, useEffect, useState, useCallback } from 'react';

interface LoudAlarmProps {
  active: boolean;
  onStop: () => void;
}

const LoudAlarm: React.FC<LoudAlarmProps> = ({ active, onStop }) => {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const nodesRef = useRef<OscillatorNode[]>([]);
  const gainRef = useRef<GainNode | null>(null);
  const [flash, setFlash] = useState(false);
  const flashInterval = useRef<number>(0);
  const holdTimer = useRef<number>(0);
  const [holdProgress, setHoldProgress] = useState(0);
  const holdingRef = useRef(false);

  const startAlarm = useCallback(() => {
    if (audioCtxRef.current) return;

    const ctx = new AudioContext();
    audioCtxRef.current = ctx;

    const gain = ctx.createGain();
    gain.gain.value = 1.0;
    gain.connect(ctx.destination);
    gainRef.current = gain;

    // Siren oscillator 1 — sweeping frequency
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(800, ctx.currentTime);
    osc1.frequency.linearRampToValueAtTime(1600, ctx.currentTime + 0.5);
    osc1.frequency.linearRampToValueAtTime(800, ctx.currentTime + 1.0);
    osc1.frequency.setValueAtTime(800, ctx.currentTime + 1.0);
    // Loop the sweep
    const scheduleLoop = () => {
      if (!audioCtxRef.current) return;
      const now = audioCtxRef.current.currentTime;
      osc1.frequency.linearRampToValueAtTime(1600, now + 0.5);
      osc1.frequency.linearRampToValueAtTime(800, now + 1.0);
      setTimeout(scheduleLoop, 1000);
    };
    setTimeout(scheduleLoop, 1000);

    const g1 = ctx.createGain();
    g1.gain.value = 0.6;
    osc1.connect(g1).connect(gain);
    osc1.start();

    // Siren oscillator 2 — different pattern
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = 440;
    const g2 = ctx.createGain();
    g2.gain.value = 0.3;
    osc2.connect(g2).connect(gain);
    osc2.start();

    // Modulate osc2
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 6;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 200;
    lfo.connect(lfoGain).connect(osc2.frequency);
    lfo.start();

    nodesRef.current = [osc1, osc2, lfo];

    // Vibration
    if (navigator.vibrate) {
      const vibrateLoop = () => {
        if (audioCtxRef.current) {
          navigator.vibrate([200, 100, 200, 100, 400]);
          setTimeout(vibrateLoop, 1000);
        }
      };
      vibrateLoop();
    }

    // Screen flash
    flashInterval.current = window.setInterval(() => {
      setFlash(f => !f);
    }, 150);
  }, []);

  const stopAlarm = useCallback(() => {
    nodesRef.current.forEach(n => {
      try { n.stop(); } catch (_) { /* noop */ }
    });
    nodesRef.current = [];
    if (audioCtxRef.current) {
      audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    if (flashInterval.current) {
      clearInterval(flashInterval.current);
      flashInterval.current = 0;
    }
    navigator.vibrate?.(0);
    setFlash(false);
  }, []);

  useEffect(() => {
    if (active) {
      startAlarm();
    } else {
      stopAlarm();
    }
    return stopAlarm;
  }, [active, startAlarm, stopAlarm]);

  // Hold to stop (3 seconds)
  const handlePointerDown = () => {
    holdingRef.current = true;
    setHoldProgress(0);
    const start = Date.now();
    const tick = () => {
      if (!holdingRef.current) return;
      const elapsed = Date.now() - start;
      const p = Math.min(elapsed / 3000, 1);
      setHoldProgress(p);
      if (p >= 1) {
        holdingRef.current = false;
        onStop();
        return;
      }
      holdTimer.current = window.requestAnimationFrame(tick);
    };
    holdTimer.current = window.requestAnimationFrame(tick);
  };

  const handlePointerUp = () => {
    holdingRef.current = false;
    setHoldProgress(0);
    if (holdTimer.current) {
      cancelAnimationFrame(holdTimer.current);
    }
  };

  if (!active) return null;

  return (
    <div
      className="fixed inset-0 z-[99999] flex flex-col items-center justify-center transition-colors duration-75"
      style={{
        backgroundColor: flash ? '#dc2626' : '#000000',
      }}
    >
      {/* Flashing warning stripes */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {flash && (
          <>
            <div className="absolute top-0 left-0 right-0 h-20 bg-gradient-to-b from-yellow-400/40 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 h-20 bg-gradient-to-t from-yellow-400/40 to-transparent" />
          </>
        )}
      </div>

      {/* Main content */}
      <div className="relative z-10 text-center">
        <div className="text-8xl mb-4 animate-bounce">🚨</div>
        <h1 className={`text-4xl font-black tracking-widest mb-2 ${flash ? 'text-white' : 'text-red-500'}`}>
          S.O.S.
        </h1>
        <p className={`text-lg font-bold ${flash ? 'text-yellow-200' : 'text-red-400'}`}>
          ALARM ACTIVATED
        </p>
        <p className="text-sm text-zinc-400 mt-2">
          Location shared with contacts
        </p>
      </div>

      {/* Hold to stop button */}
      <div className="relative mt-12">
        <button
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="relative w-24 h-24 rounded-full bg-zinc-900/80 border-2 border-zinc-600 flex items-center justify-center overflow-hidden active:scale-95 transition-transform"
        >
          {/* Progress ring */}
          <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 100 100">
            <circle
              cx="50"
              cy="50"
              r="46"
              fill="none"
              stroke="#52525b"
              strokeWidth="4"
            />
            <circle
              cx="50"
              cy="50"
              r="46"
              fill="none"
              stroke="#ef4444"
              strokeWidth="4"
              strokeDasharray={`${holdProgress * 289} 289`}
              strokeLinecap="round"
            />
          </svg>
          <div className="relative z-10 text-center">
            <p className="text-[10px] font-bold text-zinc-400 uppercase">Hold</p>
            <p className="text-[10px] font-bold text-zinc-400 uppercase">3 sec</p>
          </div>
        </button>
        <p className="text-[10px] text-zinc-600 text-center mt-2">To deactivate</p>
      </div>
    </div>
  );
};

export default LoudAlarm;
