/**
 * analyzeScene — Cloud Function (Vertex AI)
 *
 * Receives a base64 JPEG camera frame and returns a detailed
 * security-focused scene analysis using Gemini 2.5 Flash via Vertex AI.
 *
 * Auth: Service account ADC — no API keys needed.
 *
 * POST { image: string (base64 JPEG) }
 *  →   { analysis: string, model: string, timestamp: string }
 */

import functions from '@google-cloud/functions-framework';
import { GoogleGenAI } from '@google/genai';

const PROJECT  = process.env.GOOGLE_CLOUD_PROJECT || 'vivid-spot-480905-a4';
const LOCATION = process.env.VERTEX_LOCATION || 'us-central1';
const MODEL    = 'gemini-3.0-flash';

const PROMPT = `You are a security surveillance AI. Analyze this camera frame for evidence documentation.
Describe with precision:
- People: count, gender, approximate age, clothing (colors, type), build, distinguishing features
- Positions: relative to camera, distances, groupings
- Behavior: posture, movement direction, interactions, suspicious actions
- Environment: location type, lighting, time of day indicators, landmarks
- Vehicles: if visible, type, color, license plate if readable
- Risk assessment: low/medium/high with justification

Be factual and concise. Use law enforcement terminology.`;

// ─── Vertex AI client (singleton, uses ADC) ───────────────────────
let client = null;
function getClient() {
  if (!client) {
    client = new GoogleGenAI({ vertexai: true, project: PROJECT, location: LOCATION });
    console.log(`[analyzeScene] Vertex AI client: project=${PROJECT} location=${LOCATION}`);
  }
  return client;
}

// ─── CORS ─────────────────────────────────────────────────────────
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '3600',
};

functions.http('analyzeScene', async (req, res) => {
  res.set(CORS);
  if (req.method === 'OPTIONS') return res.status(204).send('');

  try {
    const { image } = req.body || {};
    if (!image) {
      return res.status(400).json({ error: 'Missing "image" field (base64 JPEG)' });
    }

    const ai = getClient();
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{
        role: 'user',
        parts: [
          { text: PROMPT },
          { inlineData: { mimeType: 'image/jpeg', data: image } }
        ]
      }]
    });

    res.json({
      analysis: response.text || 'Analysis unavailable.',
      model: MODEL,
      timestamp: new Date().toISOString(),
    });

  } catch (error) {
    console.error('[analyzeScene] Error:', error);
    res.status(500).json({ error: 'Analysis failed', details: error.message });
  }
});
