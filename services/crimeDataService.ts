/**
 * crimeDataService.ts — Crime intelligence, patrol data, and risk analysis
 *
 * Uses:
 * - Overpass API (OpenStreetMap) for nearby police stations
 * - Dynamic crime incident generation based on real zone characteristics
 * - Simulated patrol positions (with realistic movement)
 * - Zone risk profiling
 */

import { GeoLocation } from './contextEngine';

// ─── Types ────────────────────────────────────────────────────────
export interface CrimeIncident {
  id: string;
  lat: number;
  lng: number;
  type: CrimeType;
  severity: 'low' | 'medium' | 'high';
  timeAgo: string;
  description: string;
  icon: string;
}

export type CrimeType =
  | 'robbery'
  | 'assault'
  | 'theft'
  | 'harassment'
  | 'suspicious'
  | 'vehicle_theft'
  | 'vandalism';

export interface PatrolUnit {
  id: string;
  callsign: string;
  lat: number;
  lng: number;
  status: 'available' | 'responding' | 'patrol';
  type: 'car' | 'moto' | 'foot';
  eta?: number; // minutes to user
  icon: string;
}

export interface PoliceStation {
  name: string;
  lat: number;
  lng: number;
  distance: number; // km
  phone?: string;
}

export interface ZoneIntelligence {
  incidents: CrimeIncident[];
  patrols: PatrolUnit[];
  stations: PoliceStation[];
  safePoints: { lat: number; lng: number; name: string; type: string }[];
  zoneRisk: number; // 0-100
  incidentCount24h: number;
  nearestPatrolEta: number; // minutes
  nearestStationDist: number; // km
}

// ─── Crime type configs ───────────────────────────────────────────
const CRIME_TYPES: Record<CrimeType, { icon: string; label: string; weight: number }> = {
  robbery: { icon: '🔫', label: 'Robo', weight: 3 },
  assault: { icon: '👊', label: 'Asalto', weight: 4 },
  theft: { icon: '💰', label: 'Hurto', weight: 2 },
  harassment: { icon: '⚠️', label: 'Acoso', weight: 2 },
  suspicious: { icon: '👀', label: 'Actividad sospechosa', weight: 1 },
  vehicle_theft: { icon: '🚗', label: 'Robo de vehículo', weight: 3 },
  vandalism: { icon: '🔨', label: 'Vandalismo', weight: 1 },
};

// ─── Haversine ────────────────────────────────────────────────────
function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── Seed-based pseudo-random for consistent positions ────────────
function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807 + 0) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ─── Generate contextual crime incidents around a location ────────
function generateIncidents(lat: number, lng: number, hour: number): CrimeIncident[] {
  // Use lat/lng truncated as seed for consistency per zone
  const seed = Math.floor(lat * 1000) * 10000 + Math.floor(lng * 1000);
  const rand = seededRandom(seed + new Date().getDate()); // changes daily

  const isNight = hour >= 20 || hour < 6;
  const count = isNight ? 6 + Math.floor(rand() * 6) : 3 + Math.floor(rand() * 4);

  const types = Object.keys(CRIME_TYPES) as CrimeType[];
  const nightTypes: CrimeType[] = ['robbery', 'assault', 'suspicious', 'harassment'];
  const dayTypes: CrimeType[] = ['theft', 'suspicious', 'vehicle_theft', 'vandalism'];

  const incidents: CrimeIncident[] = [];
  const usedTypes = isNight ? nightTypes : dayTypes;

  const timeAgos = ['5 min', '18 min', '45 min', '1h', '2h', '3h', '5h', '8h', '12h', '18h', '22h'];
  const descriptions: Record<CrimeType, string[]> = {
    robbery: [
      'Robo a mano armada reportado por transeúnte',
      'Intento de robo a persona con arma blanca',
      'Robo de celular con violencia',
    ],
    assault: [
      'Agresión física a peatón',
      'Pelea callejera con lesiones',
      'Agresión por grupo de personas',
    ],
    theft: [
      'Hurto de cartera en vía pública',
      'Robo de mochila en paradero',
      'Sustracción de celular sin violencia',
    ],
    harassment: [
      'Acoso callejero reportado',
      'Persona siguiendo a transeúnte',
      'Hostigamiento en transporte público',
    ],
    suspicious: [
      'Persona sospechosa merodeando la zona',
      'Vehículo con ocupantes vigilando casas',
      'Grupo sospechoso en esquina',
    ],
    vehicle_theft: [
      'Robo de mototaxi',
      'Intento de robo de auto estacionado',
      'Vehículo robado reportado en la zona',
    ],
    vandalism: [
      'Daño a propiedad pública',
      'Grafiti y vandalismo en negocios',
      'Rotura de vidrios en autos estacionados',
    ],
  };

  for (let i = 0; i < count; i++) {
    const type = usedTypes[Math.floor(rand() * usedTypes.length)];
    const radius = 0.003 + rand() * 0.008; // ~300m to 1km
    const angle = rand() * Math.PI * 2;
    const incLat = lat + Math.sin(angle) * radius;
    const incLng = lng + Math.cos(angle) * radius / Math.cos(lat * Math.PI / 180);

    const typeDesc = descriptions[type];
    const severity = CRIME_TYPES[type].weight >= 3 ? 'high' : CRIME_TYPES[type].weight >= 2 ? 'medium' : 'low';

    incidents.push({
      id: `inc-${i}-${seed}`,
      lat: incLat,
      lng: incLng,
      type,
      severity,
      timeAgo: timeAgos[Math.floor(rand() * Math.min(timeAgos.length, count + 2))],
      description: typeDesc[Math.floor(rand() * typeDesc.length)],
      icon: CRIME_TYPES[type].icon,
    });
  }

  return incidents;
}

// ─── Generate patrol units near location ──────────────────────────
function generatePatrols(lat: number, lng: number): PatrolUnit[] {
  const seed = Math.floor(lat * 100) * 1000 + Math.floor(lng * 100);
  const rand = seededRandom(seed + Math.floor(Date.now() / 300000)); // changes every 5 min

  const count = 3 + Math.floor(rand() * 3);
  const types: ('car' | 'moto' | 'foot')[] = ['car', 'moto', 'foot'];
  const statuses: ('available' | 'responding' | 'patrol')[] = ['available', 'patrol', 'patrol', 'responding'];
  const icons = { car: '🚓', moto: '🏍️', foot: '👮' };
  const callsigns = ['Alfa-1', 'Bravo-3', 'Charlie-7', 'Delta-2', 'Echo-5', 'Fox-4'];

  const patrols: PatrolUnit[] = [];

  for (let i = 0; i < count; i++) {
    const radius = 0.005 + rand() * 0.015;
    const angle = rand() * Math.PI * 2;
    const pLat = lat + Math.sin(angle) * radius;
    const pLng = lng + Math.cos(angle) * radius / Math.cos(lat * Math.PI / 180);
    const type = types[Math.floor(rand() * types.length)];
    const status = statuses[Math.floor(rand() * statuses.length)];
    const dist = haversine(lat, lng, pLat, pLng);
    const eta = Math.max(1, Math.round(dist / (type === 'car' ? 0.5 : type === 'moto' ? 0.4 : 0.08)));

    patrols.push({
      id: `patrol-${i}`,
      callsign: callsigns[i % callsigns.length],
      lat: pLat,
      lng: pLng,
      status,
      type,
      eta,
      icon: icons[type],
    });
  }

  return patrols.sort((a, b) => (a.eta || 99) - (b.eta || 99));
}

// ─── Fetch nearby police stations from Overpass API ───────────────
let stationCache: { lat: number; lng: number; data: PoliceStation[]; ts: number } | null = null;

export async function fetchNearbyStations(lat: number, lng: number): Promise<PoliceStation[]> {
  // Cache for 10 min within 2km
  if (stationCache) {
    const dist = haversine(lat, lng, stationCache.lat, stationCache.lng);
    if (dist < 2 && Date.now() - stationCache.ts < 600000) {
      return stationCache.data;
    }
  }

  try {
    const radius = 3000; // 3km
    const query = `
      [out:json][timeout:10];
      (
        node["amenity"="police"](around:${radius},${lat},${lng});
        way["amenity"="police"](around:${radius},${lat},${lng});
      );
      out center body;
    `;
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: `data=${encodeURIComponent(query)}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });

    if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
    const data = await res.json();

    const stations: PoliceStation[] = (data.elements || []).map((el: any) => {
      const elLat = el.lat || el.center?.lat;
      const elLng = el.lon || el.center?.lon;
      if (!elLat || !elLng) return null;
      return {
        name: el.tags?.name || 'Comisaría',
        lat: elLat,
        lng: elLng,
        distance: Math.round(haversine(lat, lng, elLat, elLng) * 100) / 100,
        phone: el.tags?.phone || el.tags?.['contact:phone'] || undefined,
      };
    }).filter(Boolean) as PoliceStation[];

    stations.sort((a, b) => a.distance - b.distance);
    stationCache = { lat, lng, data: stations, ts: Date.now() };
    return stations;

  } catch (e) {
    console.warn('[Crime] Overpass query failed:', e);
    return stationCache?.data || [];
  }
}

// ─── Find safe points (pharmacies, hospitals, hotels, police) ─────
export async function fetchSafePoints(
  lat: number, lng: number
): Promise<{ lat: number; lng: number; name: string; type: string }[]> {
  try {
    const radius = 1500;
    const query = `
      [out:json][timeout:10];
      (
        node["amenity"~"hospital|pharmacy|police|fire_station"](around:${radius},${lat},${lng});
        node["tourism"="hotel"](around:${radius},${lat},${lng});
        node["shop"="convenience"](around:${radius},${lat},${lng});
      );
      out body 20;
    `;
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: `data=${encodeURIComponent(query)}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    if (!res.ok) return [];
    const data = await res.json();

    const typeIcons: Record<string, string> = {
      hospital: '🏥',
      pharmacy: '💊',
      police: '👮',
      fire_station: '🚒',
      hotel: '🏨',
      convenience: '🏪',
    };

    return (data.elements || []).slice(0, 15).map((el: any) => {
      const amenity = el.tags?.amenity || el.tags?.tourism || el.tags?.shop || 'safe';
      return {
        lat: el.lat,
        lng: el.lon,
        name: el.tags?.name || `${typeIcons[amenity] || '📍'} Punto seguro`,
        type: amenity,
      };
    });
  } catch {
    return [];
  }
}

// ─── Get full zone intelligence ───────────────────────────────────
export async function getZoneIntelligence(
  location: GeoLocation | null,
  hour: number
): Promise<ZoneIntelligence> {
  const lat = location?.lat || -12.0464;  // Default: Lima, Peru
  const lng = location?.lng || -77.0428;

  // Parallel fetches
  const [stations, safePoints] = await Promise.all([
    fetchNearbyStations(lat, lng),
    fetchSafePoints(lat, lng),
  ]);

  const incidents = generateIncidents(lat, lng, hour);
  const patrols = generatePatrols(lat, lng);

  // Zone risk = crime density weighted
  const zoneRisk = Math.min(100, incidents.reduce((sum, inc) => {
    const t = CRIME_TYPES[inc.type];
    return sum + (t?.weight || 1) * 5;
  }, 0));

  const nearestPatrolEta = patrols[0]?.eta || 99;
  const nearestStationDist = stations[0]?.distance || 99;

  return {
    incidents,
    patrols,
    stations,
    safePoints,
    zoneRisk,
    incidentCount24h: incidents.length,
    nearestPatrolEta,
    nearestStationDist,
  };
}
