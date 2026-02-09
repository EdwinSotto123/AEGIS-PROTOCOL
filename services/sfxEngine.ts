/**
 * SFXEngine — Hybrid audio engine for deterrence
 * 
 * Plays REAL audio files (.mp3) from assets/audio/ for maximum realism,
 * with procedural fallbacks for effects that don't need files.
 * 
 * Architecture:
 * - Real audio files: sirens, dogs, radio chatter, car sounds, etc.
 * - Procedural: radio static crackle (still synthesized as base layer)
 * - Layering: multiple sounds play simultaneously per protocol
 * - Volume control: master gain + per-sound gain
 */

import { ProtocolType } from '../types';

// ─── Audio file manifest (only files that ACTUALLY exist on disk) ──
const AUDIO_FILES = {
  // Police / Dispatch — 7 files
  siren1: '/assets/audio/policia/79v9r71pzu8-police-siren-sfx-10.mp3',
  siren2: '/assets/audio/policia/socb4p1medq-police-siren-sfx-2.mp3',
  siren3: '/assets/audio/policia/uk00liy9ny-police-siren-sfx-9.mp3',
  radioChatter: '/assets/audio/policia/radio-chatter.mp3',
  radioBeep: '/assets/audio/policia/radio-beep.mp3',
  carApproaching: '/assets/audio/policia/car-approaching.mp3',
  walkieStatic: '/assets/audio/policia/walkie-static.mp3',

  // K9 / Dogs — 2 files
  dogBarkingAggressive: '/assets/audio/perros/dog-barking-aggressive.mp3',
  dogBarkingMultiple: '/assets/audio/perros/dog-barking-multiple.mp3',

  // Family / People — 6 files
  carEngineIdle: '/assets/audio/gente/car-engine-idle.mp3',
  carHornAggressive: '/assets/audio/gente/car-horn-aggressive.mp3',
  crowdMurmur: '/assets/audio/gente/crowd-murmur.mp3',
  footstepsRunning: '/assets/audio/gente/footsteps-running.mp3',
  firmVoice: '/assets/audio/gente/A_man_with_a_firm_an_#4-1770636165345.mp3',
  incomingCall: '/assets/audio/gente/Incoming_call_sound_#3-1770635999713.mp3',
} as const;

type AudioKey = keyof typeof AUDIO_FILES;

interface SoundConfig {
  key: AudioKey;
  volume: number;
  loop: boolean;
  delay: number;
  fadeIn?: number;
}

// ─── Protocol sound layers ────────────────────────────────────────
const PROTOCOL_SOUNDS: Record<string, SoundConfig[]> = {
  [ProtocolType.DISPATCH]: [
    { key: 'radioChatter', volume: 0.18, loop: true, delay: 0, fadeIn: 2 },
    { key: 'walkieStatic', volume: 0.08, loop: true, delay: 500, fadeIn: 1 },
    { key: 'radioBeep', volume: 0.25, loop: false, delay: 1500 },
    { key: 'siren1', volume: 0.3, loop: true, delay: 3000, fadeIn: 4 },
    { key: 'carApproaching', volume: 0.22, loop: false, delay: 12000 },
    { key: 'radioBeep', volume: 0.2, loop: false, delay: 8000 },
    { key: 'siren2', volume: 0.2, loop: false, delay: 20000, fadeIn: 3 },
    { key: 'firmVoice', volume: 0.3, loop: false, delay: 25000 },
  ],
  [ProtocolType.OVERWATCH]: [
    // No overwatch audio files — uses procedural + shared police/ambient files
    { key: 'walkieStatic', volume: 0.06, loop: true, delay: 0, fadeIn: 2 },
    { key: 'radioBeep', volume: 0.12, loop: false, delay: 4000 },
    { key: 'radioChatter', volume: 0.07, loop: true, delay: 6000, fadeIn: 3 },
    { key: 'carApproaching', volume: 0.1, loop: false, delay: 15000, fadeIn: 3 },
    { key: 'radioBeep', volume: 0.15, loop: false, delay: 20000 },
    { key: 'siren3', volume: 0.08, loop: false, delay: 30000, fadeIn: 5 },
  ],
  [ProtocolType.K9]: [
    { key: 'dogBarkingAggressive', volume: 0.45, loop: true, delay: 0, fadeIn: 1 },
    { key: 'dogBarkingMultiple', volume: 0.35, loop: false, delay: 3000, fadeIn: 2 },
    { key: 'walkieStatic', volume: 0.06, loop: true, delay: 500, fadeIn: 1 },
    { key: 'radioBeep', volume: 0.12, loop: false, delay: 6000 },
    { key: 'dogBarkingAggressive', volume: 0.5, loop: false, delay: 10000 },
    { key: 'dogBarkingMultiple', volume: 0.4, loop: false, delay: 18000, fadeIn: 1 },
    { key: 'siren3', volume: 0.15, loop: false, delay: 22000, fadeIn: 3 },
    { key: 'firmVoice', volume: 0.25, loop: false, delay: 28000 },
  ],
  [ProtocolType.FAMILY]: [
    { key: 'carEngineIdle', volume: 0.2, loop: true, delay: 0, fadeIn: 2 },
    { key: 'footstepsRunning', volume: 0.35, loop: false, delay: 3000 },
    { key: 'crowdMurmur', volume: 0.12, loop: true, delay: 2000, fadeIn: 3 },
    { key: 'carHornAggressive', volume: 0.45, loop: false, delay: 7000 },
    { key: 'firmVoice', volume: 0.3, loop: false, delay: 10000 },
    { key: 'footstepsRunning', volume: 0.3, loop: false, delay: 15000 },
    { key: 'siren1', volume: 0.15, loop: false, delay: 25000, fadeIn: 5 },
    { key: 'carHornAggressive', volume: 0.35, loop: false, delay: 30000 },
  ],
};

type StopFn = () => void;

export class SFXEngine {
  private ctx: AudioContext;
  private master: GainNode;
  private stops: StopFn[] = [];
  private audioCache: Map<string, AudioBuffer> = new Map();
  private loadingPromises: Map<string, Promise<AudioBuffer | null>> = new Map();

  constructor(audioContext: AudioContext) {
    this.ctx = audioContext;
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.25;
    this.master.connect(this.ctx.destination);
  }

  // ─── Load an audio file (cached) ─────────────────────────────────
  private async loadAudio(url: string): Promise<AudioBuffer | null> {
    if (this.audioCache.has(url)) return this.audioCache.get(url)!;
    if (this.loadingPromises.has(url)) return this.loadingPromises.get(url)!;

    const promise = (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) {
          console.warn(`[SFX] File not found: ${url} (${response.status}) — will use procedural fallback`);
          return null;
        }
        const arrayBuffer = await response.arrayBuffer();
        const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
        this.audioCache.set(url, audioBuffer);
        return audioBuffer;
      } catch (e) {
        console.warn(`[SFX] Error loading ${url}:`, e);
        return null;
      } finally {
        this.loadingPromises.delete(url);
      }
    })();

    this.loadingPromises.set(url, promise);
    return promise;
  }

  // ─── Play a single audio file ─────────────────────────────────────
  private playSoundFile(buffer: AudioBuffer, volume: number, loop: boolean, fadeIn?: number): StopFn {
    if (this.ctx.state === 'closed') return () => {};

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;

    const gain = this.ctx.createGain();
    if (fadeIn && fadeIn > 0) {
      gain.gain.setValueAtTime(0, this.ctx.currentTime);
      gain.gain.linearRampToValueAtTime(volume, this.ctx.currentTime + fadeIn);
    } else {
      gain.gain.value = volume;
    }

    source.connect(gain);
    gain.connect(this.master);
    source.start();

    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      try {
        const now = this.ctx.currentTime;
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + 0.1);
        setTimeout(() => {
          try { source.stop(); } catch {}
          source.disconnect(); gain.disconnect();
        }, 150);
      } catch {
        try { source.stop(); } catch {}
        source.disconnect(); gain.disconnect();
      }
    };

    if (!loop) {
      source.onended = () => {
        if (!stopped) { stopped = true; source.disconnect(); gain.disconnect(); }
      };
    }

    this.stops.push(stop);
    return stop;
  }

  // ─── Start all sounds for a protocol ────────────────────────────
  async startProtocolSFX(protocolId: string): Promise<void> {
    const sounds = PROTOCOL_SOUNDS[protocolId];
    if (!sounds) {
      console.warn(`[SFX] No sound config for protocol: ${protocolId}`);
      this.radioStatic();
      return;
    }

    console.log(`[SFX] Loading ${sounds.length} sounds for ${protocolId}...`);

    // Pre-load all unique audio files in parallel
    const uniqueUrls = [...new Set(sounds.map(s => AUDIO_FILES[s.key]))];
    await Promise.all(uniqueUrls.map(url => this.loadAudio(url)));

    let loadedCount = 0;
    for (const url of uniqueUrls) {
      if (this.audioCache.has(url)) loadedCount++;
    }
    console.log(`[SFX] Loaded ${loadedCount}/${uniqueUrls.length} audio files. Starting playback.`);

    // Start each sound with its configured delay
    for (const sound of sounds) {
      const url = AUDIO_FILES[sound.key];
      const buffer = this.audioCache.get(url);

      if (!buffer) continue; // Skip missing files silently — procedural fills the gap

      if (sound.delay > 0) {
        const timeout = setTimeout(() => {
          if (this.ctx.state !== 'closed') {
            this.playSoundFile(buffer, sound.volume, sound.loop, sound.fadeIn);
          }
        }, sound.delay);
        this.stops.push(() => clearTimeout(timeout));
      } else {
        this.playSoundFile(buffer, sound.volume, sound.loop, sound.fadeIn);
      }
    }

    // Always add procedural radio static as a subtle base layer
    this.radioStatic();

    // Protocol-specific procedural extras
    if (protocolId === ProtocolType.OVERWATCH) {
      // Add procedural heartbeat and wind since no overwatch audio files exist
      setTimeout(() => { if (this.ctx.state !== 'closed') this.heartbeatProcedural(); }, 2000);
      setTimeout(() => { if (this.ctx.state !== 'closed') this.windProcedural(); }, 0);
    }
  }

  // ─── Play a one-shot sound by key ───────────────────────────────
  async playOneShot(key: AudioKey, volume: number = 0.4): Promise<void> {
    const url = AUDIO_FILES[key];
    const buffer = await this.loadAudio(url);
    if (buffer) this.playSoundFile(buffer, volume, false);
  }

  // ═══════════════════════════════════════════════════════════════════
  // PROCEDURAL FALLBACKS
  // ═══════════════════════════════════════════════════════════════════

  /** Police siren — alternating 700⇄900 Hz */
  siren(): StopFn {
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc1.type = 'sine'; osc2.type = 'sine'; gain.gain.value = 0;
    osc1.connect(gain); osc2.connect(gain); gain.connect(this.master);
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 4);
    for (let i = 0; i < 600; i++) {
      const t = now + i * 0.8;
      osc1.frequency.setValueAtTime(700, t); osc1.frequency.linearRampToValueAtTime(900, t + 0.4);
      osc1.frequency.setValueAtTime(900, t + 0.4); osc1.frequency.linearRampToValueAtTime(700, t + 0.8);
      osc2.frequency.setValueAtTime(1400, t); osc2.frequency.linearRampToValueAtTime(1800, t + 0.4);
      osc2.frequency.setValueAtTime(1800, t + 0.4); osc2.frequency.linearRampToValueAtTime(1400, t + 0.8);
    }
    osc1.start(); osc2.start();
    const stop = () => { try { osc1.stop(); osc2.stop(); } catch {} osc1.disconnect(); osc2.disconnect(); gain.disconnect(); };
    this.stops.push(stop); return stop;
  }

  /** Radio static — bandpass white noise */
  radioStatic(): StopFn {
    const bufLen = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) d[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3500; bp.Q.value = 0.7;
    const lfo = this.ctx.createOscillator(); const lfoGain = this.ctx.createGain();
    lfo.type = 'square'; lfo.frequency.value = 6; lfoGain.gain.value = 0.02; lfo.connect(lfoGain);
    const gain = this.ctx.createGain(); gain.gain.value = 0.03;
    src.connect(bp); bp.connect(gain); lfoGain.connect(gain.gain); gain.connect(this.master);
    src.start(); lfo.start();
    const stop = () => { try { src.stop(); lfo.stop(); } catch {} src.disconnect(); bp.disconnect(); gain.disconnect(); lfo.disconnect(); lfoGain.disconnect(); };
    this.stops.push(stop); return stop;
  }

  /** Radio beeps — periodic chirps */
  radioBeeps(): StopFn {
    let alive = true;
    const beep = () => {
      if (!alive || this.ctx.state === 'closed') return;
      const osc = this.ctx.createOscillator(); const g = this.ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = 1000 + Math.random() * 400; g.gain.value = 0;
      osc.connect(g); g.connect(this.master);
      const t = this.ctx.currentTime;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.07, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.start(t); osc.stop(t + 0.15);
      osc.onended = () => { osc.disconnect(); g.disconnect(); };
      setTimeout(beep, 4000 + Math.random() * 6000);
    };
    setTimeout(beep, 2000);
    const stop = () => { alive = false; }; this.stops.push(stop); return stop;
  }

  /** Engine rumble — low-frequency car approaching */
  engineRumble(): StopFn {
    const osc1 = this.ctx.createOscillator(); const osc2 = this.ctx.createOscillator(); const gain = this.ctx.createGain();
    osc1.type = 'sawtooth'; osc1.frequency.value = 42; osc2.type = 'triangle'; osc2.frequency.value = 58;
    gain.gain.value = 0; const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(0.06, now + 3);
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 150;
    osc1.connect(lp); osc2.connect(lp); lp.connect(gain); gain.connect(this.master); osc1.start(); osc2.start();
    const stop = () => { try { osc1.stop(); osc2.stop(); } catch {} osc1.disconnect(); osc2.disconnect(); lp.disconnect(); gain.disconnect(); };
    this.stops.push(stop); return stop;
  }

  /** Horn blast — short aggressive */
  hornBlast(): StopFn {
    const osc1 = this.ctx.createOscillator(); const osc2 = this.ctx.createOscillator(); const gain = this.ctx.createGain();
    osc1.type = 'square'; osc1.frequency.value = 350; osc2.type = 'square'; osc2.frequency.value = 440;
    gain.gain.value = 0.12; osc1.connect(gain); osc2.connect(gain); gain.connect(this.master); osc1.start(); osc2.start();
    const t = this.ctx.currentTime;
    gain.gain.setValueAtTime(0.12, t + 1.2); gain.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    osc1.stop(t + 1.5); osc2.stop(t + 1.5);
    const stop = () => { try { osc1.stop(); osc2.stop(); } catch {} osc1.disconnect(); osc2.disconnect(); gain.disconnect(); };
    this.stops.push(stop); return stop;
  }

  /** Procedural heartbeat — slow, tense double-thump */
  heartbeatProcedural(): StopFn {
    let alive = true;
    const beat = () => {
      if (!alive || this.ctx.state === 'closed') return;
      const t = this.ctx.currentTime;
      // Double thump: two short low-frequency pulses
      for (const offset of [0, 0.15]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine'; osc.frequency.value = 55;
        g.gain.setValueAtTime(0, t + offset);
        g.gain.linearRampToValueAtTime(0.08, t + offset + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.15);
        osc.connect(g); g.connect(this.master);
        osc.start(t + offset); osc.stop(t + offset + 0.2);
        osc.onended = () => { osc.disconnect(); g.disconnect(); };
      }
      setTimeout(beat, 1200 + Math.random() * 200);
    };
    beat();
    const stop = () => { alive = false; };
    this.stops.push(stop); return stop;
  }

  /** Procedural wind — filtered noise with slow modulation */
  windProcedural(): StopFn {
    const bufLen = this.ctx.sampleRate * 4;
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) d[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 400; bp.Q.value = 0.3;
    const lfo = this.ctx.createOscillator(); const lfoGain = this.ctx.createGain();
    lfo.type = 'sine'; lfo.frequency.value = 0.15; lfoGain.gain.value = 200;
    lfo.connect(lfoGain); lfoGain.connect(bp.frequency);
    const gain = this.ctx.createGain(); gain.gain.value = 0;
    gain.gain.setValueAtTime(0, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.06, this.ctx.currentTime + 4);
    src.connect(bp); bp.connect(gain); gain.connect(this.master);
    src.start(); lfo.start();
    const stop = () => {
      try { src.stop(); lfo.stop(); } catch {}
      src.disconnect(); bp.disconnect(); gain.disconnect(); lfo.disconnect(); lfoGain.disconnect();
    };
    this.stops.push(stop); return stop;
  }

  /** Stop all active effects */
  stopAll(): void {
    this.stops.forEach(s => { try { s(); } catch {} });
    this.stops = [];
  }

  /** Set overall SFX volume (0–1) */
  setVolume(v: number): void {
    this.master.gain.value = Math.max(0, Math.min(1, v));
  }
}
