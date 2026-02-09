/**
 * liveToken — Cloud Function (Vertex AI)
 *
 * Returns an OAuth2 access token from the service account via ADC
 * so the frontend can connect directly to the Vertex AI Live API
 * WebSocket without ANY API key — zero keys anywhere.
 *
 * Auth: Service account ADC — no API keys needed.
 * The SA needs "Vertex AI User" role (roles/aiplatform.user).
 *
 * POST { model?: string, voiceName?: string }
 *  →   { accessToken, project, location, model, wsUrl, expiresIn }
 */

import functions from '@google-cloud/functions-framework';
import { GoogleAuth } from 'google-auth-library';

const PROJECT  = process.env.GOOGLE_CLOUD_PROJECT || 'vivid-spot-480905-a4';
const LOCATION = process.env.VERTEX_LOCATION || 'us-central1';
// IMPORTANT: Vertex AI Live API model names differ from Gemini API names!
// Vertex AI: gemini-live-*   vs   Gemini API: gemini-*-native-audio-preview-*
const DEFAULT_MODEL = 'gemini-live-2.5-flash-native-audio';
const API_VERSION = 'v1beta1';

// ─── Auth client (singleton, uses ADC) ────────────────────────────
let auth = null;
function getAuth() {
  if (!auth) {
    auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    });
    console.log(`[liveToken] GoogleAuth ADC initialized for project=${PROJECT}`);
  }
  return auth;
}

// ─── CORS ─────────────────────────────────────────────────────────
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '3600',
};

functions.http('liveToken', async (req, res) => {
  res.set(CORS);
  if (req.method === 'OPTIONS') return res.status(204).send('');

  try {
    const model = req.body?.model || DEFAULT_MODEL;
    const voiceName = req.body?.voiceName || 'Kore';

    // Get access token from the service account (ADC — no API key)
    const authClient = await getAuth().getClient();
    const tokenResponse = await authClient.getAccessToken();
    const accessToken = tokenResponse?.token || tokenResponse;

    if (!accessToken) {
      return res.status(500).json({ error: 'Failed to obtain access token from service account' });
    }

    // Build the fully-authenticated WebSocket URL
    // The access_token query param lets the browser connect without custom headers
    const wsBase = `wss://${LOCATION}-aiplatform.googleapis.com/ws/google.cloud.aiplatform.${API_VERSION}.LlmBidiService/BidiGenerateContent`;
    const wsUrl = `${wsBase}?access_token=${encodeURIComponent(accessToken)}`;

    // Full Vertex AI model resource path
    const modelPath = `projects/${PROJECT}/locations/${LOCATION}/publishers/google/models/${model}`;

    console.log(`[liveToken] Access token issued, model=${model}, location=${LOCATION}`);

    res.json({
      accessToken,
      wsUrl,
      modelPath,
      project: PROJECT,
      location: LOCATION,
      model,
      voiceName,
      expiresIn: 3600,
      timestamp: new Date().toISOString(),
    });

  } catch (error) {
    console.error('[liveToken] Error:', error);
    res.status(500).json({ error: 'Token generation failed', details: error.message });
  }
});
