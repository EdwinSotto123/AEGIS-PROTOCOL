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
  description: string;       // "man with black hoodie"
  clothing: string;           // "dark hoodie, jeans"
  position: string;           // "3 o'clock, 5 meters"
  behavior: string;           // "walking towards you" / "stationary, watching"
  threatLevel: 'none' | 'low' | 'medium' | 'high';
  distanceMeters: number;
  isApproaching: boolean;
}

export interface SceneIntelligence {
  // People
  personCount: number;
  persons: DetectedPerson[];

  // Environment
  environmentType: string;    // "urban street", "park", "parking lot"
  lighting: string;           // "well lit", "dark", "partial shadows"
  timePerception: string;     // "deep night", "dusk"
  weatherHint: string;        // "dry", "visible rain", "fog"

  // Threat Assessment
  overallThreat: 'clear' | 'low' | 'medium' | 'high' | 'critical';
  threatFactors: string[];    // ["person following", "dark area", "no visible escape"]
  safeFactors: string[];      // ["well-lit area", "people around", "open shops"]

  // Movement & Changes (delta from previous frame)
  sceneChanged: boolean;
  changes: string[];          // ["new person appeared on the left", "subject moved 2m closer"]

  // Objects & Vehicles
  vehicles: string[];         // ["dark car parked with engine running"]
  objects: string[];           // ["abandoned bag", "bicycle"]

  // Escape & Safety
  escapeRoutes: string[];     // ["lit street to the right", "open store 20m ahead"]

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
    time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
    timeOfDay: ctx.timeOfDay,
    isDark: ctx.isDark,
    location: ctx.locationInfo
      ? `${ctx.locationInfo.neighborhood || ctx.locationInfo.district || 'unknown'}, ${ctx.locationInfo.city || ''}`
      : 'unknown',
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
        description: p.description || 'person',
        clothing: p.clothing || 'not visible',
        position: p.position || 'unknown',
        behavior: p.behavior || 'stationary',
        threatLevel: p.threatLevel || 'none',
        distanceMeters: p.distanceMeters ?? 10,
        isApproaching: p.isApproaching ?? false,
      })),
      environmentType: parsed.environmentType || 'unknown',
      lighting: parsed.lighting || 'undetermined',
      timePerception: parsed.timePerception || ctx?.timeOfDay || 'unknown',
      weatherHint: parsed.weatherHint || 'undetermined',
      overallThreat: parsed.overallThreat || 'clear',
      threatFactors: parsed.threatFactors || [],
      safeFactors: parsed.safeFactors || [],
      sceneChanged: parsed.sceneChanged ?? (analysisCount === 0),
      changes: parsed.changes || [],
      vehicles: parsed.vehicles || [],
      objects: parsed.objects || [],
      escapeRoutes: parsed.escapeRoutes || [],
      summary: parsed.summary || 'Scene analyzed.',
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
    environmentType: 'unknown', lighting: 'undetermined',
    timePerception: ctx?.timeOfDay || 'unknown', weatherHint: 'undetermined',
    overallThreat: 'clear', threatFactors: [], safeFactors: [],
    sceneChanged: false, changes: [],
    vehicles: [], objects: [], escapeRoutes: [],
    summary: 'Visual analysis not available.',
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
  const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const locStr = ctx?.locationInfo
    ? `${ctx.locationInfo.street || ctx.locationInfo.neighborhood}, ${ctx.locationInfo.district}`
    : 'active location';

  // Person descriptions block
  const personBlock = intel.persons.length > 0
    ? intel.persons.map(p =>
        `- ${p.description} (${p.clothing}), position ${p.position}, ${p.behavior}, ` +
        `distance ~${p.distanceMeters}m, ${p.isApproaching ? 'APPROACHING!' : 'stationary'}, ` +
        `threat: ${p.threatLevel}`
      ).join('\n')
    : '- No persons detected in current frame';

  // Changes block
  const changeBlock = intel.sceneChanged && intel.changes.length > 0
    ? `\nCHANGES DETECTED:\n${intel.changes.map(c => `- ${c}`).join('\n')}`
    : '';

  // Threat summary
  const threatEmoji = {
    clear: '🟢', low: '🟡', medium: '🟠', high: '🔴', critical: '🚨'
  }[intel.overallThreat];

  const baseIntel = `[VISUAL INTEL ${timeStr}] ${threatEmoji} Threat: ${intel.overallThreat.toUpperCase()}
Environment: ${intel.environmentType}, lighting: ${intel.lighting}
Persons: ${intel.personCount}
${personBlock}${changeBlock}
${intel.threatFactors.length > 0 ? `Risk factors: ${intel.threatFactors.join(', ')}` : ''}
${intel.escapeRoutes.length > 0 ? `Escape routes: ${intel.escapeRoutes.join(', ')}` : ''}
${intel.vehicles.length > 0 ? `Vehicles: ${intel.vehicles.join(', ')}` : ''}`;

  // Protocol-specific wrapping — tells the Live agent HOW to use this intel
  const briefings: Record<string, string> = {

    DISPATCH: `${baseIntel}

[DISPATCH DIRECTIVE] You are Central. Use this visual intelligence to coordinate units.
${intel.personCount > 0
  ? `THERE ARE ${intel.personCount} visible person(s). Describe each by their clothing and EXACT position to units. Give police radio-style descriptions: "Subject wearing ${intel.persons[0]?.clothing || 'dark clothing'}, at ${intel.persons[0]?.position || 'the area'}".`
  : 'Zone visually clear. Maintain active monitoring and report status to units.'}
${intel.overallThreat === 'high' || intel.overallThreat === 'critical'
  ? 'ESCALATE TO CODE 3! All units, immediate response. Describe the threats specifically.'
  : ''}
Location confirmed: ${locStr}. Respond IN CHARACTER with specific video information. DO NOT repeat previous content.`,

    OVERWATCH: `${baseIntel}

[OVERWATCH DIRECTIVE] You are Ghost, sniper. This is your scope view.
${intel.personCount > 0
  ? `CONTACTS: ${intel.personCount}. ${intel.persons.map(p => `"${p.description}" at ${p.position}, ${p.distanceMeters}m, ${p.isApproaching ? 'APPROACHING — scope tracking' : 'stationary — monitoring'}`).join('. ')}.`
  : 'Sector clear. Report status and scan perimeter.'}
${intel.overallThreat === 'high' || intel.overallThreat === 'critical'
  ? 'THREAT DETECTED. Report that you have a solution on the target. Cold, lethal voice.'
  : ''}
Report using military terminology. Distances, clock positions, threat assessment. WHISPER.`,

    K9: `${baseIntel}

[K9 DIRECTIVE] You are Kovacs, K9 handler. Rex and Kaiser are REACTING.
${intel.personCount > 0
  ? `THE DOGS DETECT ${intel.personCount} PERSON(S)! SHOUT directly at: ${intel.persons.map(p => `"HEY, YOU! ${p.description.toUpperCase()}! ${p.clothing.toUpperCase()}! DON'T MOVE!"`).join(' ')}. The dogs are GOING CRAZY over them!`
  : 'The dogs are still alert! Aggressive patrolling. Bark commands at Rex and Kaiser.'}
${intel.overallThreat === 'high' || intel.overallThreat === 'critical'
  ? 'MAXIMUM AGGRESSION! The dogs are about to break free. THREATEN to release them!'
  : ''}
SHOUT. Alternate between dog commands and threats. CONTROLLED CHAOS.`,

    FAMILY: `${baseIntel}

[FAMILY DIRECTIVE] You are Marco, the furious father. You're arriving by car.
${intel.personCount > 0
  ? `YOU SEE ${intel.personCount} person(s) near your child. REACT: ${intel.persons.map(p => `"I see you, ${p.description}! Wearing ${p.clothing}! ${p.distanceMeters} meters from my kid!"`).join(' ')}. THREATEN that you're almost there.`
  : 'You don\'t see immediate threats but you\'re still on your way. Reassure your child but stay alert.'}
${intel.overallThreat === 'high' || intel.overallThreat === 'critical'
  ? 'MAXIMUM FURY! Someone is threatening your family. Mention the police and that you have everything recorded.'
  : ''}
REAL protective father emotion. Alternate between calming your child and threatening strangers.`,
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
  if (!CF_VISION) return 'Deep analysis not available.';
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
    return data.result || 'Deep analysis not available.';
  } catch (e) {
    console.warn('[VisionIntel] CF deep analysis failed:', e);
    return 'Deep analysis not available.';
  }
}
