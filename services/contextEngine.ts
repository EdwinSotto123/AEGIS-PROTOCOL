/**
 * contextEngine.ts — Dynamic Context Awareness Engine
 *
 * Gathers real-time environmental data:
 * - GPS location + reverse geocode
 * - Time of day / daylight classification
 * - Battery level
 * - Device motion / speed
 * - Network status
 * - Ambient light (if available)
 *
 * Produces a EnvironmentContext snapshot used to dynamically
 * adjust prompts, UI, risk levels, and AI behavior.
 */

// ─── Types ────────────────────────────────────────────────────────
export interface GeoLocation {
  lat: number;
  lng: number;
  accuracy: number;       // meters
  speed: number | null;   // m/s
  heading: number | null;
  altitude: number | null;
  timestamp: number;
}

export interface LocationInfo {
  neighborhood: string;
  district: string;
  city: string;
  street: string;
  fullAddress: string;
}

export type TimeOfDay = 'dawn' | 'morning' | 'afternoon' | 'night';
export type RiskLevel = 'low' | 'moderate' | 'high' | 'critical';

export interface EnvironmentContext {
  location: GeoLocation | null;
  locationInfo: LocationInfo | null;
  timeOfDay: TimeOfDay;
  hour: number;
  isDark: boolean;
  riskLevel: RiskLevel;
  riskScore: number;        // 0-100
  riskFactors: string[];
  battery: number | null;   // 0-100
  isCharging: boolean;
  isOnline: boolean;
  speed: number;            // km/h
  isMoving: boolean;
  greeting: string;
  contextSummary: string;   // Human-readable summary for AI
  aiContextPrompt: string;  // Inject into Gemini Live system prompt
}

// ─── Time of day ──────────────────────────────────────────────────
function getTimeOfDay(hour: number): TimeOfDay {
  if (hour >= 0 && hour < 6) return 'dawn';
  if (hour >= 6 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 19) return 'afternoon';
  return 'night';
}

function isDarkTime(hour: number): boolean {
  return hour < 6 || hour >= 19;
}

function getGreeting(hour: number): string {
  if (hour >= 0 && hour < 6) return 'Be careful at this hour';
  if (hour >= 6 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 19) return 'Good afternoon';
  return 'Good evening, stay alert';
}

// ─── Risk calculation ─────────────────────────────────────────────
function calculateRisk(
  hour: number,
  speed: number,
  location: GeoLocation | null,
  crimeNearby: number = 0
): { score: number; level: RiskLevel; factors: string[] } {
  let score = 0;
  const factors: string[] = [];

  // Time factor (night = more risky)
  if (hour >= 22 || hour < 5) {
    score += 35;
    factors.push('High-risk hour (early morning)');
  } else if (hour >= 19 || hour < 6) {
    score += 20;
    factors.push('Nighttime hours');
  }

  // Speed factor (walking alone at night)
  if (speed > 0 && speed < 8 && (hour >= 20 || hour < 6)) {
    score += 15;
    factors.push('Walking alone at night');
  }

  // Low accuracy = less precise position
  if (location && location.accuracy > 50) {
    score += 5;
    factors.push('Low GPS accuracy');
  }

  // Crime data factor
  if (crimeNearby > 5) {
    score += 25;
    factors.push(`${crimeNearby} incidents reported nearby`);
  } else if (crimeNearby > 2) {
    score += 15;
    factors.push(`${crimeNearby} incidents reported nearby`);
  }

  // Day weekend night
  const day = new Date().getDay();
  if ((day === 5 || day === 6) && (hour >= 22 || hour < 4)) {
    score += 10;
    factors.push('Weekend night');
  }

  score = Math.min(100, score);

  let level: RiskLevel = 'low';
  if (score >= 70) level = 'critical';
  else if (score >= 45) level = 'high';
  else if (score >= 25) level = 'moderate';

  return { score, level, factors };
}

// ─── Reverse Geocode via Nominatim (free, no key) ────────────────
let lastGeocode: { lat: number; lng: number; info: LocationInfo; ts: number } | null = null;

async function reverseGeocode(lat: number, lng: number): Promise<LocationInfo | null> {
  // Cache for 60s within 200m
  if (lastGeocode) {
    const dist = haversine(lat, lng, lastGeocode.lat, lastGeocode.lng);
    if (dist < 200 && Date.now() - lastGeocode.ts < 60000) {
      return lastGeocode.info;
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=en`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'AegisProtocol/1.0' }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const addr = data.address || {};

    const info: LocationInfo = {
      neighborhood: addr.neighbourhood || addr.suburb || addr.quarter || '',
      district: addr.city_district || addr.district || addr.county || '',
      city: addr.city || addr.town || addr.village || '',
      street: addr.road || addr.pedestrian || '',
      fullAddress: data.display_name || '',
    };

    lastGeocode = { lat, lng, info, ts: Date.now() };
    return info;
  } catch (e) {
    console.warn('[Context] Reverse geocode failed:', e);
    return null;
  }
}

// ─── Haversine distance (meters) ──────────────────────────────────
function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── Battery API ──────────────────────────────────────────────────
async function getBattery(): Promise<{ level: number; charging: boolean }> {
  try {
    const batt = await (navigator as any).getBattery?.();
    if (batt) {
      return { level: Math.round(batt.level * 100), charging: batt.charging };
    }
  } catch {}
  return { level: -1, charging: false };
}

// ─── GPS watch ────────────────────────────────────────────────────
let currentGeo: GeoLocation | null = null;
let geoWatchId: number | null = null;

export function startLocationWatch(): void {
  if (geoWatchId !== null) return;
  if (!navigator.geolocation) return;

  geoWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      currentGeo = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speed: pos.coords.speed,
        heading: pos.coords.heading,
        altitude: pos.coords.altitude,
        timestamp: pos.timestamp,
      };
    },
    (err) => console.warn('[Context] GPS error:', err.message),
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
  );
}

export function stopLocationWatch(): void {
  if (geoWatchId !== null) {
    navigator.geolocation.clearWatch(geoWatchId);
    geoWatchId = null;
  }
}

export function getCurrentGeo(): GeoLocation | null {
  return currentGeo;
}

// ─── Build full context snapshot ──────────────────────────────────
export async function getEnvironmentContext(
  crimeNearby: number = 0
): Promise<EnvironmentContext> {
  const now = new Date();
  const hour = now.getHours();
  const tod = getTimeOfDay(hour);
  const dark = isDarkTime(hour);
  const greeting = getGreeting(hour);

  const loc = currentGeo;
  const speedKmh = loc?.speed ? Math.round(loc.speed * 3.6) : 0;
  const isMoving = speedKmh > 2;

  const { score, level, factors } = calculateRisk(hour, speedKmh, loc, crimeNearby);
  const batt = await getBattery();
  const online = navigator.onLine;

  let locationInfo: LocationInfo | null = null;
  if (loc) {
    locationInfo = await reverseGeocode(loc.lat, loc.lng);
  }

  const locStr = locationInfo
    ? `${locationInfo.street}${locationInfo.street ? ', ' : ''}${locationInfo.neighborhood || locationInfo.district}, ${locationInfo.city}`
    : loc ? `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}` : 'Location not available';

  const contextSummary = [
    `📍 ${locStr}`,
    `🕐 ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })} (${tod})`,
    dark ? '🌙 Dark' : '☀️ Daylight',
    `⚡ Risk: ${level} (${score}/100)`,
    isMoving ? `🚶 Moving (~${speedKmh} km/h)` : '📌 Stationary',
    batt.level >= 0 ? `🔋 ${batt.level}%${batt.charging ? ' ⚡' : ''}` : '',
    factors.length > 0 ? `⚠️ ${factors.join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const aiContextPrompt = buildAIContextPrompt(
    locStr, tod, hour, dark, level, score, factors, speedKmh, isMoving, locationInfo
  );

  return {
    location: loc,
    locationInfo,
    timeOfDay: tod,
    hour,
    isDark: dark,
    riskLevel: level,
    riskScore: score,
    riskFactors: factors,
    battery: batt.level >= 0 ? batt.level : null,
    isCharging: batt.charging,
    isOnline: online,
    speed: speedKmh,
    isMoving,
    greeting,
    contextSummary,
    aiContextPrompt,
  };
}

// ─── Build dynamic AI context injection ──────────────────────────
function buildAIContextPrompt(
  location: string,
  timeOfDay: TimeOfDay,
  hour: number,
  isDark: boolean,
  riskLevel: RiskLevel,
  riskScore: number,
  factors: string[],
  speed: number,
  isMoving: boolean,
  locInfo: LocationInfo | null
): string {
  const timeMap: Record<TimeOfDay, string> = {
    dawn: 'It is early morning, the streets are dark and empty. Maximum alert.',
    morning: 'It is morning, there is natural light. Normal activity on the streets.',
    afternoon: 'It is afternoon. There is activity in the area.',
    night: 'It is nighttime. Darkness and fewer people on the streets. Maintain elevated alert.',
  };

  const riskMap: Record<RiskLevel, string> = {
    low: 'Current risk level is LOW. Maintain normal deterrent presence.',
    moderate: 'Risk level is MODERATE. Increase deterrence intensity.',
    high: 'HIGH RISK LEVEL. Maximum intensity. All units must be on maximum alert.',
    critical: 'CRITICAL RISK LEVEL! Total emergency. All units at maximum. Extreme situation.',
  };

  return `[CONTEXT UPDATE — REAL-TIME ENVIRONMENT]
Location: ${location}${locInfo?.neighborhood ? ` (Neighborhood: ${locInfo.neighborhood})` : ''}
${timeMap[timeOfDay]}
Exact time: ${String(hour).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}
Lighting: ${isDark ? 'DARK — reduced visibility' : 'Natural daylight'}
${riskMap[riskLevel]}
Risk score: ${riskScore}/100
${factors.length > 0 ? `Factors: ${factors.join('; ')}` : ''}
${isMoving ? `The protected person is MOVING at ~${speed} km/h` : 'The protected person is STATIONARY at their position'}
REMEMBER: Adapt your response to this context. Mention the zone, the time, the darkness. Be specific with what you SEE in the video and RELATE it to the real environment.`;
}
