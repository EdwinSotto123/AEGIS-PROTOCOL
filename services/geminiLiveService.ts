/**
 * geminiLiveService.ts — Gemini Live API via Vertex AI (raw WebSocket)
 *
 * ZERO API keys — everything goes through Vertex AI ADC.
 *
 * Architecture:
 * 1. liveToken CF (Vertex AI ADC) → short-lived OAuth2 access token
 * 2. Frontend connects directly to Vertex AI Live WebSocket
 *    with access_token as URL query parameter
 * 3. Raw BidiGenerateContent protocol (no @google/genai SDK needed)
 *
 * Wire format: Vertex AI BidiGenerateContent (v1beta1)
 *   Setup:    { setup: { model, generationConfig, systemInstruction, ... } }
 *   Video:    { realtimeInput: { video: { mimeType, data } } }
 *   Text:     { clientContent: { turns: [...], turnComplete } }
 *   Response: { setupComplete | serverContent: { modelTurn, outputTranscription, turnComplete, interrupted } }
 */

import { ProtocolType, FakeCallerType } from '../types';
import { LIVE_SYSTEM_INSTRUCTIONS, getFakeCallInstruction } from '../constants';

// ─── Cloud Functions URLs (Vertex AI, deployed individually) ──────
const CF_ANALYZE = import.meta.env.VITE_CF_ANALYZE_SCENE || '';
const CF_AUDIO   = import.meta.env.VITE_CF_GENERATE_AUDIO || '';
const CF_TOKEN   = import.meta.env.VITE_CF_LIVE_TOKEN || '';

// ─── Model IDs ────────────────────────────────────────────────────
// IMPORTANT: Vertex AI Live API uses different model names than Gemini API!
// Vertex AI: gemini-live-*   |   Gemini API: gemini-*-native-audio-*
const LIVE_MODEL = "gemini-live-2.5-flash-native-audio";

// ─── Types ────────────────────────────────────────────────────────
export interface LiveSessionCallbacks {
  onAudioChunk: (pcmData: ArrayBuffer) => void;
  onTranscript?: (text: string) => void;
  onInterrupted?: () => void;
  onTurnComplete?: () => void;
  onSetupComplete?: () => void;
  onError?: (error: any) => void;
  onConnected?: () => void;
  onDisconnected?: () => void;
}

export interface LiveSessionHandle {
  readonly isConnected: boolean;
  sendVideoFrame: (base64Jpeg: string) => void;
  sendTextCommand: (text: string) => void;
  sendContextUpdate: (contextPrompt: string) => void;
  close: () => void;
}

// ─── Token response type ──────────────────────────────────────────
interface LiveTokenResponse {
  accessToken: string;
  wsUrl: string;
  modelPath: string;
  project: string;
  location: string;
  model: string;
  voiceName: string;
  expiresIn: number;
}

// ─── Raw WebSocket Vertex AI Live Session ─────────────────────────

export async function connectLiveSession(
  protocolId: ProtocolType,
  voiceName: string,
  callbacks: LiveSessionCallbacks,
  callerType?: FakeCallerType,
): Promise<LiveSessionHandle> {
  // Step 1: Get Vertex AI access token + wsUrl from Cloud Function
  console.log('[Live] Requesting Vertex AI access token from CF...');
  const tokenData = await getLiveToken(LIVE_MODEL, voiceName);
  if (!tokenData?.wsUrl || !tokenData?.modelPath) {
    throw new Error('Failed to obtain Vertex AI token from liveToken CF. Is VITE_CF_LIVE_TOKEN configured?');
  }
  console.log(`[Live] Token obtained. Connecting to Vertex AI Live (${tokenData.location})...`);

  let connected = false;
  let ws: WebSocket | null = null;

  return new Promise<LiveSessionHandle>((resolve, reject) => {
    // Step 2: Connect raw WebSocket with access_token in URL
    ws = new WebSocket(tokenData!.wsUrl);
    // Ensure binary messages arrive as ArrayBuffer (not Blob)
    ws.binaryType = 'arraybuffer';

    const setupTimeout = setTimeout(() => {
      if (!connected) {
        reject(new Error('Live session setup timed out (15s)'));
        ws?.close();
      }
    }, 15000);

    ws.onopen = () => {
      console.log('[Live] WebSocket opened, sending setup...');

      // Step 3: Send Vertex AI BidiGenerateContentSetup message
      const systemInstruction = getFakeCallInstruction(callerType || null, protocolId);
      const setupMessage = {
        setup: {
          model: tokenData!.modelPath,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            enableAffectiveDialog: true,
          },
          systemInstruction: {
            parts: [{ text: systemInstruction }],
          },
          outputAudioTranscription: {},
        },
      };
      ws!.send(JSON.stringify(setupMessage));
    };

    // Helper: parse incoming message (string or ArrayBuffer → JSON)
    const parseMessage = (data: any): any => {
      if (typeof data === 'string') return JSON.parse(data);
      if (data instanceof ArrayBuffer) {
        return JSON.parse(new TextDecoder().decode(data));
      }
      // Shouldn't reach here with binaryType='arraybuffer', but safety net
      throw new Error(`Unexpected message type: ${typeof data}`);
    };

    ws.onmessage = (event) => {
      try {
        const msg = parseMessage(event.data);

        // ─── Setup complete ─────────────────────────────────
        if (msg.setupComplete !== undefined) {
          console.log('[Live] Setup complete — session ready');
          connected = true;
          clearTimeout(setupTimeout);
          callbacks.onConnected?.();
          callbacks.onSetupComplete?.();

          // Resolve the handle now that session is ready
          resolve(handle);
          return;
        }

        // ─── Server content ─────────────────────────────────
        const sc = msg.serverContent;
        if (sc) {
          // Audio data from model
          if (sc.modelTurn?.parts) {
            for (const part of sc.modelTurn.parts) {
              const inlineData = part.inlineData;
              if (inlineData?.data) {
                const raw = inlineData.data;
                let bytes: Uint8Array;
                if (typeof raw === 'string') {
                  const binaryStr = atob(raw);
                  bytes = new Uint8Array(binaryStr.length);
                  for (let i = 0; i < binaryStr.length; i++) {
                    bytes[i] = binaryStr.charCodeAt(i);
                  }
                } else {
                  bytes = new Uint8Array(raw as ArrayBuffer);
                }
                callbacks.onAudioChunk(bytes.buffer as ArrayBuffer);
              }
            }
          }

          // Output transcription
          if (sc.outputTranscription?.text) {
            callbacks.onTranscript?.(sc.outputTranscription.text);
          }

          // Interrupted by user
          if (sc.interrupted) {
            callbacks.onInterrupted?.();
          }

          // Turn complete
          if (sc.turnComplete) {
            callbacks.onTurnComplete?.();
          }
        }
      } catch (e) {
        console.warn('[Live] Failed to parse message:', e);
      }
    };

    ws.onerror = (e) => {
      console.error('[Live] WebSocket error:', e);
      connected = false;
      callbacks.onError?.(e);
      if (!connected) reject(e);
    };

    ws.onclose = (e) => {
      console.log('[Live] WebSocket closed:', e.code, e.reason || '(no reason)');
      connected = false;
      clearTimeout(setupTimeout);
      callbacks.onDisconnected?.();
    };

    // ─── Build handle ──────────────────────────────────────
    const handle: LiveSessionHandle = {
      get isConnected() { return connected; },

      sendVideoFrame: (base64Jpeg: string) => {
        if (!connected || !ws || ws.readyState !== WebSocket.OPEN) return;
        try {
          ws.send(JSON.stringify({
            realtimeInput: {
              video: { mimeType: 'image/jpeg', data: base64Jpeg },
            },
          }));
        } catch {
          // Silently fail — frame drops are OK
        }
      },

      sendTextCommand: (text: string) => {
        if (!connected || !ws || ws.readyState !== WebSocket.OPEN) return;
        try {
          ws.send(JSON.stringify({
            clientContent: {
              turns: [{ role: 'user', parts: [{ text }] }],
              turnComplete: true,
            },
          }));
        } catch (e) {
          console.warn('[Live] Send text failed:', e);
        }
      },

      sendContextUpdate: (contextPrompt: string) => {
        if (!connected || !ws || ws.readyState !== WebSocket.OPEN) return;
        try {
          ws.send(JSON.stringify({
            clientContent: {
              turns: [{ role: 'user', parts: [{ text: contextPrompt }] }],
              turnComplete: false,
            },
          }));
        } catch (e) {
          console.warn('[Live] Context update failed:', e);
        }
      },

      close: () => {
        connected = false;
        try { ws?.close(); } catch {}
      },
    };
  });
}

// ─── One-shot scene analysis (Cloud Function only) ────────────────
export async function analyzeSceneDetailed(frameBase64: string): Promise<string> {
  if (!CF_ANALYZE) {
    return 'Scene analysis unavailable — CF not configured.';
  }
  try {
    const res = await fetch(CF_ANALYZE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: frameBase64 }),
    });
    const data = await res.json();
    return data.analysis || 'Analysis unavailable.';
  } catch (e) {
    console.warn('[CF] analyzeScene failed:', e);
    return 'Analysis failed.';
  }
}

// ─── Generate audio via Cloud Function (Vertex AI TTS) ────────────
export async function generateAudioCF(
  text: string,
  voiceName: string = 'Kore',
  systemInstruction: string = ''
): Promise<{ audio: string; mimeType: string } | null> {
  if (!CF_AUDIO) return null;
  try {
    const res = await fetch(CF_AUDIO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voiceName, systemInstruction }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    console.warn('[CF] generateAudio failed:', e);
    return null;
  }
}

// ─── Get Vertex AI access token via Cloud Function (ADC) ──────────
export async function getLiveToken(
  model?: string,
  voiceName?: string
): Promise<LiveTokenResponse | null> {
  if (!CF_TOKEN) return null;
  try {
    const res = await fetch(CF_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, voiceName }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    console.warn('[CF] liveToken failed:', e);
    return null;
  }
}
