/**
 * aegis-vision — Cloud Function (Vertex AI)
 *
 * Unified vision intelligence endpoint for AEGIS Protocol.
 * Handles ALL Gemini AI calls so NO API keys are exposed client-side.
 *
 * Actions:
 *   "analyze"  → Gemini 3.0 Flash — fast frame analysis → SceneIntelligence JSON
 *   "deep"     → Gemini 3.0 Pro   — deep threat reasoning (high/critical)
 *   "quick"    → Gemini 2.5 Flash — one-word threat level
 *
 * Auth: Service account ADC — no API keys needed.
 *
 * POST { action, image, context?, previousSummary?, currentIntel? }
 *  →   { result, model, action, timestamp }
 */

import functions from '@google-cloud/functions-framework';
import { GoogleGenAI } from '@google/genai';

const PROJECT  = process.env.GOOGLE_CLOUD_PROJECT || 'vivid-spot-480905-a4';
const LOCATION = process.env.VERTEX_LOCATION || 'us-central1';

// Gemini 3
const MODEL_FLASH = 'gemini-3.0-flash-preview';
const MODEL_PRO   = 'gemini-3.0-pro-preview';

// ─── Vertex AI client (singleton, uses ADC) ───────────────────────
let client = null;
function getClient() {
  if (!client) {
    client = new GoogleGenAI({
      vertexai: true,
      project: PROJECT,
      location: LOCATION,
    });
    console.log(`[vision] Vertex AI client: project=${PROJECT} location=${LOCATION}`);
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

// ─── Build vision analysis prompt ─────────────────────────────────
function buildAnalyzePrompt(context, previousSummary) {
  const contextBlock = context
    ? `CONTEXTO AMBIENTAL REAL:
- Hora: ${context.time || new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}
- Periodo: ${context.timeOfDay || 'desconocido'} ${context.isDark ? '(OSCURO)' : '(con luz)'}
- Ubicación: ${context.location || 'desconocida'}
- Riesgo zona: ${context.riskLevel || 'desconocido'} (${context.riskScore ?? '?'}/100)
- Factores: ${context.riskFactors?.join(', ') || 'ninguno'}
- Movimiento: ${context.isMoving ? 'Sí, ~' + context.speed + ' km/h' : 'Estático'}
`
    : '';

  const deltaBlock = previousSummary
    ? `\nANÁLISIS ANTERIOR: "${previousSummary}"\nIDENTIFICA qué CAMBIÓ desde el frame anterior.\n`
    : '\nEste es el PRIMER frame de la sesión. Establece la línea base.\n';

  return `Eres un analista de seguridad experto. Analiza esta imagen de cámara de seguridad personal en tiempo real.

${contextBlock}${deltaBlock}
RESPONDE EN JSON EXACTO con esta estructura (sin markdown, solo JSON puro):
{
  "personCount": <número de personas visibles>,
  "persons": [
    {
      "id": <número>,
      "description": "<descripción breve en español>",
      "clothing": "<ropa visible>",
      "position": "<posición relativa al portador: reloj + distancia estimada>",
      "behavior": "<qué está haciendo, hacia dónde se mueve>",
      "threatLevel": "<none|low|medium|high>",
      "distanceMeters": <distancia estimada>,
      "isApproaching": <true|false>
    }
  ],
  "environmentType": "<tipo de lugar>",
  "lighting": "<condición de iluminación>",
  "timePerception": "<percepción del momento del día>",
  "weatherHint": "<clima visible o 'indeterminado'>",
  "overallThreat": "<clear|low|medium|high|critical>",
  "threatFactors": ["<factor1>", "<factor2>"],
  "safeFactors": ["<factor1>"],
  "sceneChanged": <true|false si cambió vs análisis anterior>,
  "changes": ["<cambio1>", "<cambio2>"],
  "vehicles": ["<vehículo1>"],
  "objects": ["<objeto notable>"],
  "escapeRoutes": ["<ruta de escape visible>"],
  "summary": "<Resumen de 1-2 oraciones de la situación actual>"
}

REGLAS CRÍTICAS:
- SÉ ESPECÍFICO: describe ropa real, colores, posiciones exactas
- Si ves personas, SIEMPRE estima distancia y dirección
- threatLevel "high" = comportamiento sospechoso activo (siguiendo, bloqueando, acercándose agresivamente)
- Si la imagen es borrosa o sin contenido útil, reporta personCount:0 y overallThreat:"clear"
- SOLO JSON puro, sin backticks, sin explicación`;
}

// ─── Build deep analysis prompt ───────────────────────────────────
function buildDeepPrompt(context, currentIntel) {
  return `Eres un analista de seguridad SENIOR. Se detectó una amenaza ${currentIntel.overallThreat?.toUpperCase() || 'ALTA'}.

Análisis previo (Flash): "${currentIntel.summary || ''}"
Personas detectadas: ${(currentIntel.persons || []).map(p => `${p.description} - ${p.behavior} - amenaza: ${p.threatLevel}`).join('; ')}
Factores: ${(currentIntel.threatFactors || []).join(', ')}
${context ? `Ubicación: ${context.location || 'desconocida'}, ${context.timeOfDay || ''}, riesgo zona: ${context.riskLevel || ''}` : ''}

Con tu razonamiento avanzado, analiza la imagen en PROFUNDIDAD:
1. ¿La amenaza es REAL o falso positivo? Justifica.
2. Perfil detallado de cada persona sospechosa (edad aprox, complexión, actitud corporal)
3. ¿Qué acción debe tomar el usuario? (huir, confrontar, pedir ayuda, mantenerse)
4. Evaluación de rutas de escape con prioridad
5. ¿Debería activarse la alarma SOS automática?

Responde en español, máximo 4 oraciones directas y accionables.`;
}

// ─── Main handler ─────────────────────────────────────────────────
functions.http('vision', async (req, res) => {
  res.set(CORS);
  if (req.method === 'OPTIONS') return res.status(204).send('');

  try {
    const { action, image, context, previousSummary, currentIntel } = req.body || {};

    if (!image) {
      return res.status(400).json({ error: 'Missing "image" field (base64 JPEG)' });
    }
    if (!action || !['analyze', 'deep', 'quick'].includes(action)) {
      return res.status(400).json({ error: 'Invalid "action". Use: analyze, deep, quick' });
    }

    const ai = getClient();

    // ─── ACTION: analyze (Gemini 2.5 Flash) ────────────────────────
    if (action === 'analyze') {
      const prompt = buildAnalyzePrompt(context, previousSummary);
      const response = await ai.models.generateContent({
        model: MODEL_FLASH,
        contents: [{
          role: 'user',
          parts: [
            { text: prompt },
            { inlineData: { mimeType: 'image/jpeg', data: image } },
          ],
        }],
        config: {
          maxOutputTokens: 1024,
          responseMimeType: 'application/json',
        },
      });

      const raw = response.text || '';
      let parsed = {};
      try {
        // 1) Try direct parse after stripping markdown fences
        parsed = JSON.parse(raw.replace(/```json?\s*/g, '').replace(/```\s*/g, '').trim());
      } catch {
        try {
          // 2) Extract the outermost JSON object
          const match = raw.match(/\{[\s\S]*\}/);
          if (match) parsed = JSON.parse(match[0]);
        } catch {
          // 3) Last resort — return empty object, don't crash
          console.warn('[vision] JSON parse failed. Raw output:', raw.slice(0, 500));
          parsed = { summary: 'Análisis completado (parse parcial)', overallThreat: 'clear', personCount: 0 };
        }
      }

      return res.json({
        result: parsed,
        model: MODEL_FLASH,
        action: 'analyze',
        timestamp: new Date().toISOString(),
      });
    }

    // ─── ACTION: deep (Gemini 2.5 Pro) ─────────────────────────────
    if (action === 'deep') {
      const prompt = buildDeepPrompt(context, currentIntel || {});
      const response = await ai.models.generateContent({
        model: MODEL_PRO,
        contents: [{
          role: 'user',
          parts: [
            { text: prompt },
            { inlineData: { mimeType: 'image/jpeg', data: image } },
          ],
        }],
        config: {
          maxOutputTokens: 512,
        },
      });

      return res.json({
        result: response.text || 'Análisis profundo no disponible.',
        model: MODEL_PRO,
        action: 'deep',
        timestamp: new Date().toISOString(),
      });
    }

    // ─── ACTION: quick (Gemini 2.5 Flash) ──────────────────────────
    if (action === 'quick') {
      const response = await ai.models.generateContent({
        model: MODEL_FLASH,
        contents: [{
          role: 'user',
          parts: [
            { text: 'En UNA sola palabra responde el nivel de peligro de esta escena para una persona caminando sola: "safe", "attention", o "danger". SOLO la palabra.' },
            { inlineData: { mimeType: 'image/jpeg', data: image } },
          ],
        }],
        config: {
          maxOutputTokens: 10,
        },
      });

      const word = (response.text || '').trim().toLowerCase();
      let level = 'safe';
      if (word.includes('danger')) level = 'danger';
      else if (word.includes('attention')) level = 'attention';

      return res.json({
        result: level,
        model: MODEL_FLASH,
        action: 'quick',
        timestamp: new Date().toISOString(),
      });
    }

  } catch (error) {
    console.error('[vision] Error:', error);
    res.status(500).json({ error: 'Vision analysis failed', details: error.message });
  }
});
