/**
 * visionIntelligence.ts — AI-First Scene Analysis Pipeline
 *
 * ALL AI calls go through the aegis-vision Cloud Function (Vertex AI)
 * so NO API keys are ever exposed in the browser bundle.
 *
 * Architecture:
 *   Camera Frame → aegis-vision CF (Vertex AI) → SceneIntelligence
 *   SceneIntelligence → Protocol-specific briefing → Gemini Live (voice)
 *
 * Cloud Function actions:
 *   "analyze" → Gemini 3 Flash (fast scene analysis, structured JSON)
 *   "deep"    → Gemini 3 Pro (deep threat reasoning for high/critical)
 *   "quick"   → Gemini 3 Flash (one-word threat level, minimal thinking)
 */

import { ProtocolType } from '../types';
import { EnvironmentContext } from './contextEngine';

// ─── Cloud Function URL ───────────────────────────────────────────
const CF_VISION = import.meta.env.VITE_CF_VISION || '';

// ─── Types ────────────────────────────────────────────────────────

export interface DetectedPerson {
  id: number;
  description: string;       // "hombre con capucha negra"
  clothing: string;           // "capucha oscura, pantalón jean"
  position: string;           // "3 o'clock, 5 metros"
  behavior: string;           // "caminando hacia ti" / "estático, mirando"
  threatLevel: 'none' | 'low' | 'medium' | 'high';
  distanceMeters: number;
  isApproaching: boolean;
}

export interface SceneIntelligence {
  // People
  personCount: number;
  persons: DetectedPerson[];

  // Environment
  environmentType: string;    // "calle urbana", "parque", "estacionamiento"
  lighting: string;           // "bien iluminado", "oscuro", "sombras parciales"
  timePerception: string;     // "noche cerrada", "atardecer"
  weatherHint: string;        // "seco", "lluvia visible", "neblina"

  // Threat Assessment
  overallThreat: 'clear' | 'low' | 'medium' | 'high' | 'critical';
  threatFactors: string[];    // ["persona siguiendo", "zona oscura", "sin escape visible"]
  safeFactors: string[];      // ["zona iluminada", "gente alrededor", "comercios abiertos"]

  // Movement & Changes (delta from previous frame)
  sceneChanged: boolean;
  changes: string[];          // ["nueva persona apareció a la izquierda", "sujeto se acercó 2m"]

  // Objects & Vehicles
  vehicles: string[];         // ["auto oscuro estacionado con motor encendido"]
  objects: string[];           // ["bolsa abandonada", "bicicleta"]

  // Escape & Safety
  escapeRoutes: string[];     // ["calle iluminada a la derecha", "tienda abierta 20m adelante"]

  // Raw summary for display
  summary: string;            // 1-2 sentence human-readable summary
  timestamp: number;
}

// ─── Scene Memory (for delta detection — stays client-side) ───────
let previousSummary: string | null = null;
let analysisCount = 0;

export function resetSceneMemory(): void {
  previousSummary = null;
  analysisCount = 0;
}

// ─── Helper: build serializable context for CF ────────────────────
function serializeContext(ctx: EnvironmentContext | null) {
  if (!ctx) return null;
  return {
    time: new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }),
    timeOfDay: ctx.timeOfDay,
    isDark: ctx.isDark,
    location: ctx.locationInfo
      ? `${ctx.locationInfo.neighborhood || ctx.locationInfo.district || 'desconocida'}, ${ctx.locationInfo.city || ''}`
      : 'desconocida',
    riskLevel: ctx.riskLevel,
    riskScore: ctx.riskScore,
    riskFactors: ctx.riskFactors,
    isMoving: ctx.isMoving,
    speed: ctx.speed,
  };
}

// ─── Main Analysis Function (calls CF) ────────────────────────────

export async function analyzeFrame(
  frameBase64: string,
  ctx: EnvironmentContext | null
): Promise<SceneIntelligence> {
  if (!CF_VISION) {
    console.error('[VisionIntel] VITE_CF_VISION not configured');
    return defaultIntel(ctx);
  }

  try {
    const res = await fetch(CF_VISION, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'analyze',
        image: frameBase64,
        context: serializeContext(ctx),
        previousSummary,
      }),
    });

    if (!res.ok) throw new Error(`CF returned ${res.status}`);
    const data = await res.json();
    const parsed = data.result || {};

    const intel: SceneIntelligence = {
      personCount: parsed.personCount ?? 0,
      persons: (parsed.persons || []).map((p: any, i: number) => ({
        id: p.id ?? i + 1,
        description: p.description || 'persona',
        clothing: p.clothing || 'no visible',
        position: p.position || 'desconocida',
        behavior: p.behavior || 'estático',
        threatLevel: p.threatLevel || 'none',
        distanceMeters: p.distanceMeters ?? 10,
        isApproaching: p.isApproaching ?? false,
      })),
      environmentType: parsed.environmentType || 'desconocido',
      lighting: parsed.lighting || 'indeterminado',
      timePerception: parsed.timePerception || ctx?.timeOfDay || 'desconocido',
      weatherHint: parsed.weatherHint || 'indeterminado',
      overallThreat: parsed.overallThreat || 'clear',
      threatFactors: parsed.threatFactors || [],
      safeFactors: parsed.safeFactors || [],
      sceneChanged: parsed.sceneChanged ?? (analysisCount === 0),
      changes: parsed.changes || [],
      vehicles: parsed.vehicles || [],
      objects: parsed.objects || [],
      escapeRoutes: parsed.escapeRoutes || [],
      summary: parsed.summary || 'Escena analizada.',
      timestamp: Date.now(),
    };

    previousSummary = intel.summary;
    analysisCount++;
    return intel;

  } catch (e) {
    console.warn('[VisionIntel] CF analysis failed:', e);
    return defaultIntel(ctx);
  }
}

// ─── Default safe intel ───────────────────────────────────────────
function defaultIntel(ctx: EnvironmentContext | null): SceneIntelligence {
  return {
    personCount: 0, persons: [],
    environmentType: 'desconocido', lighting: 'indeterminado',
    timePerception: ctx?.timeOfDay || 'desconocido', weatherHint: 'indeterminado',
    overallThreat: 'clear', threatFactors: [], safeFactors: [],
    sceneChanged: false, changes: [],
    vehicles: [], objects: [], escapeRoutes: [],
    summary: 'Análisis visual no disponible.',
    timestamp: Date.now(),
  };
}

// ─── Protocol-Specific Intelligence Briefings ─────────────────────
// These transform raw SceneIntelligence into character-appropriate
// briefings that the Live agent can naturally incorporate.

export function buildLiveBriefing(
  intel: SceneIntelligence,
  protocolId: ProtocolType,
  ctx: EnvironmentContext | null
): string {
  const timeStr = new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  const locStr = ctx?.locationInfo
    ? `${ctx.locationInfo.street || ctx.locationInfo.neighborhood}, ${ctx.locationInfo.district}`
    : 'ubicación activa';

  // Person descriptions block
  const personBlock = intel.persons.length > 0
    ? intel.persons.map(p =>
        `- ${p.description} (${p.clothing}), posición ${p.position}, ${p.behavior}, ` +
        `distancia ~${p.distanceMeters}m, ${p.isApproaching ? '¡SE ACERCA!' : 'estático'}, ` +
        `amenaza: ${p.threatLevel}`
      ).join('\n')
    : '- Sin personas detectadas en el frame actual';

  // Changes block
  const changeBlock = intel.sceneChanged && intel.changes.length > 0
    ? `\nCAMBIOS DETECTADOS:\n${intel.changes.map(c => `- ${c}`).join('\n')}`
    : '';

  // Threat summary
  const threatEmoji = {
    clear: '🟢', low: '🟡', medium: '🟠', high: '🔴', critical: '🚨'
  }[intel.overallThreat];

  const baseIntel = `[INTEL VISUAL ${timeStr}] ${threatEmoji} Amenaza: ${intel.overallThreat.toUpperCase()}
Ambiente: ${intel.environmentType}, iluminación: ${intel.lighting}
Personas: ${intel.personCount}
${personBlock}${changeBlock}
${intel.threatFactors.length > 0 ? `Factores riesgo: ${intel.threatFactors.join(', ')}` : ''}
${intel.escapeRoutes.length > 0 ? `Rutas escape: ${intel.escapeRoutes.join(', ')}` : ''}
${intel.vehicles.length > 0 ? `Vehículos: ${intel.vehicles.join(', ')}` : ''}`;

  // Protocol-specific wrapping — tells the Live agent HOW to use this intel
  const briefings: Record<string, string> = {

    DISPATCH: `${baseIntel}

[DISPATCH DIRECTIVE] Eres Central. Usa esta inteligencia visual para coordinar unidades. 
${intel.personCount > 0
  ? `HAY ${intel.personCount} persona(s) visible(s). Describe a cada una por su ropa y posición EXACTA a las unidades. Da descripciones tipo radio policial: "Sujeto con ${intel.persons[0]?.clothing || 'ropa oscura'}, a ${intel.persons[0]?.position || 'la zona'}".`
  : 'Zona despejada visualmente. Mantén monitoreo activo y reporta status a unidades.'}
${intel.overallThreat === 'high' || intel.overallThreat === 'critical'
  ? '¡ESCALA A CÓDIGO 3! Todas las unidades, respuesta inmediata. Describe las amenazas específicamente.'
  : ''}
Ubicación confirmada: ${locStr}. Responde EN PERSONAJE con información específica del video. NO repitas lo anterior.`,

    OVERWATCH: `${baseIntel}

[OVERWATCH DIRECTIVE] Eres Ghost, francotirador. Esta es tu vista del scope.
${intel.personCount > 0
  ? `CONTACTOS: ${intel.personCount}. ${intel.persons.map(p => `"${p.description}" a ${p.position}, ${p.distanceMeters}m, ${p.isApproaching ? 'ACERCÁNDOSE — scope en tracking' : 'estático — monitoreando'}`).join('. ')}.`
  : 'Sector limpio. Reporta estado y escanea perímetro.'}
${intel.overallThreat === 'high' || intel.overallThreat === 'critical'
  ? 'AMENAZA DETECTADA. Informa que tienes solución en el blanco. Voz fría, letal.'
  : ''}
Reporta usando terminología militar. Distancias, posiciones de reloj, evaluación de amenaza. SUSURRA.`,

    K9: `${baseIntel}

[K9 DIRECTIVE] Eres Kovacs, handler K9. Rex y Kaiser están REACCIONANDO.
${intel.personCount > 0
  ? `¡LOS PERROS DETECTAN ${intel.personCount} PERSONA(S)! GRITA directamente a: ${intel.persons.map(p => `"¡EY, TÚ! ¡${p.description.toUpperCase()}! ¡${p.clothing.toUpperCase()}! ¡NO TE MUEVAS!"`).join(' ')}. ¡Los perros están ENLOQUECIDOS por ellos!`
  : '¡Los perros siguen alertas! Patrullaje agresivo. Ladra comandos a Rex y Kaiser.'}
${intel.overallThreat === 'high' || intel.overallThreat === 'critical'
  ? '¡MÁXIMA AGRESIVIDAD! Los perros están a punto de soltarse. ¡AMENAZA que los sueltas!'
  : ''}
GRITA. Intercala comandos a los perros con amenazas. CAOS CONTROLADO.`,

    FAMILY: `${baseIntel}

[FAMILY DIRECTIVE] Eres Marco, el papá furioso. Llegas en el auto.
${intel.personCount > 0
  ? `VES ${intel.personCount} persona(s) cerca de tu hijo. REACCIONA: ${intel.persons.map(p => `"¡Te veo, ${p.description}! ¡Con ${p.clothing}! ¡A ${p.distanceMeters} metros de mi hijo!"`).join(' ')}. AMENAZA que ya estás llegando.`
  : 'No ves amenazas inmediatas pero sigues en camino. Tranquiliza a tu hijo pero mantente alerta.'}
${intel.overallThreat === 'high' || intel.overallThreat === 'critical'
  ? '¡FURIA MÁXIMA! Alguien amenaza a tu familia. Menciona la policía y que tienes todo grabado.'
  : ''}
Emoción REAL de padre protector. Alternas entre calmar a tu hijo y amenazar a extraños.`,
  };

  return briefings[protocolId] || briefings.DISPATCH;
}

// ─── Quick threat check (lightweight, via CF) ────────────────────

export async function quickThreatCheck(frameBase64: string): Promise<'safe' | 'attention' | 'danger'> {
  if (!CF_VISION) return 'safe';
  try {
    const res = await fetch(CF_VISION, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'quick', image: frameBase64 }),
    });
    if (!res.ok) return 'safe';
    const data = await res.json();
    const word = (data.result || '').toLowerCase();
    if (word.includes('danger')) return 'danger';
    if (word.includes('attention')) return 'attention';
    return 'safe';
  } catch {
    return 'safe';
  }
}

// ─── Deep Analysis with Gemini 3 Pro (via CF) ────────────────────
export async function deepAnalyzeFrame(
  frameBase64: string,
  ctx: EnvironmentContext | null,
  currentIntel: SceneIntelligence
): Promise<string> {
  if (!CF_VISION) return 'Análisis profundo no disponible.';
  try {
    const res = await fetch(CF_VISION, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'deep',
        image: frameBase64,
        context: serializeContext(ctx),
        currentIntel: {
          overallThreat: currentIntel.overallThreat,
          summary: currentIntel.summary,
          persons: currentIntel.persons.map(p => ({
            description: p.description,
            behavior: p.behavior,
            threatLevel: p.threatLevel,
          })),
          threatFactors: currentIntel.threatFactors,
        },
      }),
    });
    if (!res.ok) throw new Error(`CF returned ${res.status}`);
    const data = await res.json();
    return data.result || 'Análisis profundo no disponible.';
  } catch (e) {
    console.warn('[VisionIntel] CF deep analysis failed:', e);
    return 'Análisis profundo no disponible.';
  }
}
