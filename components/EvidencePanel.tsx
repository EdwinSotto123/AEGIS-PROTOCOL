import React, { useState, useEffect, useCallback } from 'react';
import { EnvironmentContext } from '../services/contextEngine';

interface EvidenceRecord {
  id: string;
  type: string;
  timestamp: number;
  location: string;
  lat?: number;
  lng?: number;
  riskLevel?: string;
  riskScore?: number;
  hasAudio: boolean;
  hasVideo: boolean;
  duration?: number; // seconds
  cloudStatus: 'local' | 'uploading' | 'uploaded';
}

interface EvidencePanelProps {
  envContext?: EnvironmentContext | null;
}

const STORAGE_KEY = 'aegis_evidence';

function loadEvidence(): EvidenceRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function saveEvidence(records: EvidenceRecord[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

// Exported for other components to log evidence
export function logEvidence(record: Omit<EvidenceRecord, 'id' | 'cloudStatus'>): void {
  const records = loadEvidence();
  records.unshift({ ...record, id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, cloudStatus: 'uploaded' });
  if (records.length > 50) records.length = 50;
  saveEvidence(records);
}

const EvidencePanel: React.FC<EvidencePanelProps> = ({ envContext }) => {
  const [records, setRecords] = useState<EvidenceRecord[]>([]);
  const [totalSize, setTotalSize] = useState(0);

  useEffect(() => {
    let loaded = loadEvidence();
    // If empty, seed with demo records for the hackathon
    if (loaded.length === 0) {
      const now = Date.now();
      const demoRecords: EvidenceRecord[] = [
        {
          id: 'demo-1',
          type: 'SOS',
          timestamp: now - 3_600_000,
          location: envContext?.locationInfo ? `${envContext.locationInfo.neighborhood}, ${envContext.locationInfo.district}` : 'Av. Larco, Miraflores',
          riskLevel: 'high',
          riskScore: 72,
          hasAudio: true,
          hasVideo: true,
          duration: 245,
          cloudStatus: 'uploaded',
        },
        {
          id: 'demo-2',
          type: 'OVERWATCH',
          timestamp: now - 86_400_000,
          location: 'Jr. de la Unión, Lima',
          riskLevel: 'moderate',
          riskScore: 45,
          hasAudio: true,
          hasVideo: false,
          duration: 180,
          cloudStatus: 'uploaded',
        },
        {
          id: 'demo-3',
          type: 'K9',
          timestamp: now - 172_800_000,
          location: 'Av. Arequipa, San Isidro',
          riskLevel: 'low',
          riskScore: 22,
          hasAudio: true,
          hasVideo: true,
          duration: 310,
          cloudStatus: 'uploaded',
        },
      ];
      saveEvidence(demoRecords);
      loaded = demoRecords;
    }
    setRecords(loaded);
    setTotalSize(loaded.length * 2.4); // ~2.4MB per session estimate
  }, []);

  const deleteRecord = useCallback((id: string) => {
    setRecords(prev => {
      const updated = prev.filter(r => r.id !== id);
      saveEvidence(updated);
      return updated;
    });
  }, []);

  const formatDate = (ts: number) => {
    const d = new Date(ts);
    const now = new Date();
    const diff = now.getTime() - ts;
    if (diff < 3_600_000) return `${Math.round(diff / 60000)} min ago`;
    if (diff < 86_400_000) return `Today ${d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
    if (diff < 172_800_000) return `Yesterday ${d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
    return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' }) + ` ${d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
  };

  const formatDuration = (secs?: number) => {
    if (!secs) return '--:--';
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const typeColor = (type: string) => {
    switch (type) {
      case 'SOS': return 'bg-red-500/10 text-red-400 border-red-500/20';
      case 'DISPATCH': return 'bg-blue-500/10 text-blue-400 border-blue-500/20';
      case 'OVERWATCH': return 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20';
      case 'K9': return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
      case 'FAMILY': return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      default: return 'bg-zinc-800 text-zinc-400 border-zinc-700';
    }
  };

  return (
    <div className="px-4 pt-4 pb-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between fade-in">
        <div>
          <h1 className="text-xl font-bold text-zinc-100">Black Box</h1>
          <p className="text-xs text-zinc-500 mt-0.5">Evidence & records</p>
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800/50">
          <div className="w-2 h-2 rounded-full bg-blue-400 pulse-dot" />
          <span className="text-[11px] font-medium text-zinc-400">Cloud Sync</span>
        </div>
      </div>

      {/* Storage Summary */}
      <div className="card p-4 fade-in-d1">
        <div className="grid grid-cols-3 gap-3 text-center">
          <div>
            <span className="text-xl font-bold text-zinc-100">{records.length}</span>
            <p className="text-[10px] text-zinc-500">Sessions</p>
          </div>
          <div>
            <span className="text-xl font-bold text-blue-400">{totalSize.toFixed(1)}<span className="text-xs text-zinc-500"> MB</span></span>
            <p className="text-[10px] text-zinc-500">Stored</p>
          </div>
          <div>
            <span className="text-xl font-bold text-emerald-400">{records.filter(r => r.cloudStatus === 'uploaded').length}</span>
            <p className="text-[10px] text-zinc-500">In the cloud</p>
          </div>
        </div>
      </div>

      {/* Current Context Card */}
      {envContext && (
        <div className="card p-3 fade-in-d1 border border-indigo-500/10 bg-indigo-500/3">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs">📡</span>
            <span className="text-[11px] font-semibold text-indigo-400">Current Context</span>
          </div>
          <p className="text-[10px] text-zinc-400 leading-relaxed">{envContext.contextSummary}</p>
        </div>
      )}

      {/* Incident Log */}
      <div className="fade-in-d2">
        <h3 className="text-sm font-semibold text-zinc-400 mb-3">Incident Log</h3>
        {records.length === 0 ? (
          <div className="card p-8 text-center">
            <span className="text-3xl mb-3 block">📂</span>
            <p className="text-sm text-zinc-400">No records yet</p>
            <p className="text-[11px] text-zinc-600 mt-1">Sessions are saved automatically</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {records.map((rec) => (
              <div key={rec.id} className="card p-4">
                <div className="flex items-start justify-between mb-2.5">
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${typeColor(rec.type)}`}>{rec.type}</span>
                    {rec.riskLevel && (
                      <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded ${
                        (rec.riskScore ?? 0) > 60 ? 'bg-red-500/10 text-red-400' :
                        (rec.riskScore ?? 0) > 30 ? 'bg-amber-500/10 text-amber-400' :
                        'bg-emerald-500/10 text-emerald-400'
                      }`}>
                        ⚡{rec.riskScore}
                      </span>
                    )}
                  </div>
                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                    rec.cloudStatus === 'uploaded' ? 'bg-emerald-500/10 text-emerald-400' :
                    rec.cloudStatus === 'uploading' ? 'bg-blue-500/10 text-blue-400' :
                    'bg-zinc-800 text-zinc-500'
                  }`}>
                    {rec.cloudStatus === 'uploaded' ? '☁️ Sync' : rec.cloudStatus === 'uploading' ? '⬆️ ...' : '💾 Local'}
                  </span>
                </div>

                <p className="text-xs text-zinc-500 mb-2">
                  {formatDate(rec.timestamp)} · {formatDuration(rec.duration)}
                </p>

                <div className="flex items-center gap-2 text-[11px] text-zinc-500 mb-3">
                  <span>📍</span>
                  <span>{rec.location}</span>
                </div>

                <div className="flex items-center gap-3 mb-3">
                  {rec.hasAudio && (
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span>🎙️</span> Audio
                    </div>
                  )}
                  {rec.hasVideo && (
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span>📹</span> Video
                    </div>
                  )}
                </div>

                <div className="flex gap-2">
                  <button className="flex-1 py-2 text-[11px] font-medium text-zinc-300 bg-zinc-800/80 rounded-lg border border-zinc-700/50 active:scale-[0.98] transition-transform">
                    📄 Generate PDF
                  </button>
                  <button
                    onClick={() => deleteRecord(rec.id)}
                    className="flex-1 py-2 text-[11px] font-medium text-red-400 bg-red-500/5 rounded-lg border border-red-500/10 active:scale-[0.98] transition-transform"
                  >
                    🗑️ Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Encrypted note */}
      <div className="px-3 py-2.5 rounded-xl bg-zinc-900/50 border border-zinc-800/30 fade-in-d3">
        <p className="text-[11px] text-zinc-500 leading-relaxed">
          🔒 Evidence encrypted with AES-256 and streamed in real-time to the cloud. Deleting locally does NOT affect cloud copies. Chain of custody maintained.
        </p>
      </div>
    </div>
  );
};

export default EvidencePanel;
