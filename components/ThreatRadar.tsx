import React, { useState, useEffect, useCallback, useRef } from 'react';
import Map, { Marker, NavigationControl, Source, Layer } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { getCurrentGeo } from '../services/contextEngine';
import {
  getZoneIntelligence,
  CrimeIncident,
  ZoneIntelligence,
} from '../services/crimeDataService';

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;

interface ThreatRadarProps {
  onIncidentCount?: (count: number) => void;
  onNearestPatrol?: (eta: number) => void;
}

const ThreatRadar: React.FC<ThreatRadarProps> = ({ onIncidentCount, onNearestPatrol }) => {
  const geo = getCurrentGeo();
  const [viewState, setViewState] = useState({
    longitude: geo?.lng || -77.0428,
    latitude: geo?.lat || -12.0464,
    zoom: 14.5,
  });

  const [intel, setIntel] = useState<ZoneIntelligence | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<CrimeIncident | null>(null);
  const [showLayer, setShowLayer] = useState<'crimes' | 'patrols' | 'safe'>('crimes');
  const [loading, setLoading] = useState(true);
  const fetchedRef = useRef(false);

  const fetchIntel = useCallback(async () => {
    setLoading(true);
    const loc = getCurrentGeo();
    const hour = new Date().getHours();
    try {
      const data = await getZoneIntelligence(loc, hour);
      setIntel(data);
      onIncidentCount?.(data.incidentCount24h);
      onNearestPatrol?.(data.nearestPatrolEta);
      if (loc && !fetchedRef.current) {
        setViewState(v => ({ ...v, longitude: loc.lng, latitude: loc.lat }));
        fetchedRef.current = true;
      }
    } catch (e) {
      console.error('[ThreatRadar] Intel fetch failed:', e);
    }
    setLoading(false);
  }, [onIncidentCount, onNearestPatrol]);

  useEffect(() => {
    fetchIntel();
    const interval = setInterval(fetchIntel, 120000);
    return () => clearInterval(interval);
  }, [fetchIntel]);

  const heatmapData = intel ? {
    type: 'FeatureCollection' as const,
    features: intel.incidents.map(inc => ({
      type: 'Feature' as const,
      properties: { intensity: inc.severity === 'high' ? 1 : inc.severity === 'medium' ? 0.6 : 0.3 },
      geometry: { type: 'Point' as const, coordinates: [inc.lng, inc.lat] },
    })),
  } : null;

  const severityColors: Record<string, string> = {
    high: 'bg-red-500',
    medium: 'bg-amber-500',
    low: 'bg-yellow-500',
  };

  if (!MAPBOX_TOKEN) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-zinc-900">
        <div className="text-center">
          <div className="w-12 h-12 bg-red-500/10 rounded-xl flex items-center justify-center mx-auto mb-3 border border-red-500/20">
            <svg className="w-6 h-6 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
            </svg>
          </div>
          <p className="text-red-400 font-mono text-xs font-medium">MAP TOKEN MISSING</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full bg-zinc-900 overflow-hidden">
      <Map
        {...viewState}
        onMove={evt => setViewState(evt.viewState)}
        style={{ width: '100%', height: '100%' }}
        mapStyle="mapbox://styles/mapbox/dark-v11"
        mapboxAccessToken={MAPBOX_TOKEN}
        attributionControl={false}
      >
        {heatmapData && showLayer === 'crimes' && (
          <Source id="crime-heat" type="geojson" data={heatmapData}>
            <Layer
              id="crime-heatmap"
              type="heatmap"
              paint={{
                'heatmap-weight': ['get', 'intensity'],
                'heatmap-intensity': 1.2,
                'heatmap-color': [
                  'interpolate', ['linear'], ['heatmap-density'],
                  0, 'rgba(0,0,0,0)',
                  0.2, 'rgba(255,255,0,0.3)',
                  0.4, 'rgba(255,165,0,0.5)',
                  0.6, 'rgba(255,69,0,0.6)',
                  0.8, 'rgba(255,0,0,0.7)',
                  1, 'rgba(178,0,0,0.8)',
                ],
                'heatmap-radius': 40,
                'heatmap-opacity': 0.7,
              }}
            />
          </Source>
        )}

        {geo && (
          <Marker longitude={geo.lng} latitude={geo.lat} anchor="center">
            <div className="relative flex items-center justify-center w-8 h-8">
              <div className="absolute w-full h-full bg-indigo-500 rounded-full animate-ping opacity-20" />
              <div className="absolute w-6 h-6 bg-indigo-500/20 rounded-full" />
              <div className="relative w-3.5 h-3.5 bg-indigo-400 rounded-full border-2 border-white shadow-lg" />
            </div>
          </Marker>
        )}

        {showLayer === 'crimes' && intel?.incidents.map(inc => (
          <Marker
            key={inc.id}
            longitude={inc.lng}
            latitude={inc.lat}
            anchor="center"
            onClick={(e) => { e.originalEvent.stopPropagation(); setSelectedIncident(inc); }}
          >
            <div className={`w-3 h-3 ${severityColors[inc.severity]} rounded-full border border-white/60 shadow-md cursor-pointer hover:scale-150 transition-transform`} />
          </Marker>
        ))}

        {showLayer === 'patrols' && intel?.patrols.map(p => (
          <Marker key={p.id} longitude={p.lng} latitude={p.lat} anchor="center">
            <div className="flex flex-col items-center">
              <span className="text-lg drop-shadow-md">{p.icon}</span>
              <div className="px-1.5 py-0.5 bg-zinc-900/90 rounded text-[8px] font-bold text-blue-300 border border-blue-500/30 mt-0.5 whitespace-nowrap">
                {p.callsign} · {p.eta}min
              </div>
            </div>
          </Marker>
        ))}

        {showLayer === 'safe' && intel?.safePoints.map((sp, i) => (
          <Marker key={`safe-${i}`} longitude={sp.lng} latitude={sp.lat} anchor="center">
            <div className="w-3 h-3 bg-emerald-400 rounded-full border-[1.5px] border-white/80 shadow-md" />
          </Marker>
        ))}

        {intel?.stations.slice(0, 5).map((st, i) => (
          <Marker key={`station-${i}`} longitude={st.lng} latitude={st.lat} anchor="center">
            <div className="flex flex-col items-center">
              <span className="text-base drop-shadow-md">🏛️</span>
              <div className="px-1 py-0.5 bg-zinc-900/90 rounded text-[7px] font-medium text-zinc-300 border border-zinc-700/50 mt-0.5 max-w-[80px] truncate">
                {st.name}
              </div>
            </div>
          </Marker>
        ))}

        <div className="absolute top-3 right-3 opacity-60">
          <NavigationControl showCompass={false} />
        </div>
      </Map>

      {/* Layer switcher */}
      <div className="absolute top-3 left-3 z-10 flex gap-1.5">
        {([
          { key: 'crimes' as const, label: 'Delitos', icon: '🔴' },
          { key: 'patrols' as const, label: 'Patrullas', icon: '🚓' },
          { key: 'safe' as const, label: 'Seguros', icon: '🟢' },
        ]).map(l => (
          <button
            key={l.key}
            onClick={() => { setShowLayer(l.key); setSelectedIncident(null); }}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-medium border transition-all ${
              showLayer === l.key
                ? 'bg-zinc-800 text-zinc-100 border-zinc-600'
                : 'bg-zinc-900/80 text-zinc-400 border-zinc-800/50 backdrop-blur'
            }`}
          >
            <span className="text-xs">{l.icon}</span>
            {l.label}
          </button>
        ))}
      </div>

      {/* Stats bar */}
      {intel && (
        <div className="absolute bottom-0 left-0 right-0 z-10 px-3 py-2 bg-gradient-to-t from-zinc-950 via-zinc-950/95 to-transparent">
          <div className="flex items-center gap-3 text-[10px]">
            <div className="flex items-center gap-1">
              <div className="w-1.5 h-1.5 rounded-full bg-red-400 pulse-dot" />
              <span className="text-red-400 font-semibold">{intel.incidentCount24h} incidentes</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-blue-400">🚓</span>
              <span className="text-blue-300 font-semibold">{intel.nearestPatrolEta} min</span>
            </div>
            {intel.stations[0] && (
              <div className="flex items-center gap-1">
                <span className="text-zinc-400">🏛️</span>
                <span className="text-zinc-300">{intel.nearestStationDist.toFixed(1)} km</span>
              </div>
            )}
            {loading && <div className="w-3 h-3 border border-zinc-500 border-t-zinc-300 rounded-full animate-spin" />}
          </div>
        </div>
      )}

      {/* Selected incident popup */}
      {selectedIncident && (
        <div className="absolute bottom-12 left-3 right-3 z-20 fade-in">
          <div className="bg-zinc-900 border border-zinc-800/60 rounded-xl p-3 shadow-2xl">
            <div className="flex items-start justify-between mb-1.5">
              <div className="flex items-center gap-2">
                <span className="text-lg">{selectedIncident.icon}</span>
                <div>
                  <p className="text-xs font-semibold text-zinc-200">{selectedIncident.description}</p>
                  <p className="text-[10px] text-zinc-500">Hace {selectedIncident.timeAgo}</p>
                </div>
              </div>
              <button onClick={() => setSelectedIncident(null)} className="text-zinc-600 text-xs p-1">✕</button>
            </div>
            <div className="flex items-center gap-2 mt-2">
              <span className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded-full ${
                selectedIncident.severity === 'high' ? 'bg-red-500/20 text-red-400' :
                selectedIncident.severity === 'medium' ? 'bg-amber-500/20 text-amber-400' :
                'bg-yellow-500/20 text-yellow-400'
              }`}>
                {selectedIncident.severity === 'high' ? 'Alto' : selectedIncident.severity === 'medium' ? 'Medio' : 'Bajo'}
              </span>
              <span className="text-[10px] text-zinc-500">
                {selectedIncident.lat.toFixed(4)}, {selectedIncident.lng.toFixed(4)}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="absolute inset-0 pointer-events-none" style={{ boxShadow: 'inset 0 0 40px rgba(9,9,11,0.5)' }} />
    </div>
  );
};

export default ThreatRadar;
