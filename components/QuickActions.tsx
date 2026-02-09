import React, { useState } from 'react';
import { shareLocationToAll, callNumber } from '../services/emergencyActions';

interface QuickActionsProps {
  onAlarm: () => void;
  contacts: { name: string; phone: string }[];
  userName?: string;
}

const QuickActions: React.FC<QuickActionsProps> = ({ onAlarm, contacts, userName }) => {
  const [expanded, setExpanded] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState(false);

  const handleShareLocation = async () => {
    setSharing(true);
    const result = await shareLocationToAll(contacts, userName);
    setSharing(false);
    if (result.success) {
      setShared(true);
      setTimeout(() => setShared(false), 3000);
    }
  };

  const handleCallEmergency = () => {
    callNumber('105'); // Peru emergency number, change as needed
  };

  const handleCallContact = () => {
    if (contacts.length > 0) {
      callNumber(contacts[0].phone);
    }
  };

  if (!expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        className="fixed bottom-20 right-4 z-[10000] w-12 h-12 rounded-full bg-zinc-800 border border-zinc-700/50 flex items-center justify-center shadow-lg active:scale-90 transition-transform"
      >
        <svg className="w-5 h-5 text-zinc-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
        </svg>
      </button>
    );
  }

  return (
    <div className="fixed bottom-20 right-4 z-[10000] w-56 fade-in">
      {/* Backdrop */}
      <div className="fixed inset-0 z-[-1]" onClick={() => setExpanded(false)} />
      
      <div className="bg-zinc-900 border border-zinc-800/60 rounded-2xl p-2 shadow-2xl space-y-1">
        <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider px-2 pt-1 pb-0.5">
          Acciones rápidas
        </p>

        {/* Share Location */}
        <button
          onClick={handleShareLocation}
          disabled={sharing}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-zinc-800/60 active:bg-zinc-800 transition-colors disabled:opacity-50"
        >
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center flex-shrink-0">
            <svg className="w-4 h-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
            </svg>
          </div>
          <div className="text-left">
            <p className="text-xs font-medium text-zinc-200">
              {sharing ? 'Enviando...' : shared ? '✓ Ubicación enviada' : 'Compartir ubicación'}
            </p>
            <p className="text-[10px] text-zinc-500">WhatsApp / SMS</p>
          </div>
        </button>

        {/* Call Emergency */}
        <button
          onClick={handleCallEmergency}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-zinc-800/60 active:bg-zinc-800 transition-colors"
        >
          <div className="w-8 h-8 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center justify-center flex-shrink-0">
            <svg className="w-4 h-4 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
            </svg>
          </div>
          <div className="text-left">
            <p className="text-xs font-medium text-zinc-200">Llamar 105</p>
            <p className="text-[10px] text-zinc-500">Policía Nacional</p>
          </div>
        </button>

        {/* Call Mom/Contact */}
        {contacts.length > 0 && (
          <button
            onClick={handleCallContact}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-zinc-800/60 active:bg-zinc-800 transition-colors"
          >
            <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center flex-shrink-0">
              <span className="text-sm">👩</span>
            </div>
            <div className="text-left">
              <p className="text-xs font-medium text-zinc-200">Llamar a {contacts[0].name}</p>
              <p className="text-[10px] text-zinc-500">{contacts[0].phone}</p>
            </div>
          </button>
        )}

        {/* Loud Alarm */}
        <button
          onClick={() => { onAlarm(); setExpanded(false); }}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-zinc-800/60 active:bg-zinc-800 transition-colors"
        >
          <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center flex-shrink-0">
            <svg className="w-4 h-4 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
            </svg>
          </div>
          <div className="text-left">
            <p className="text-xs font-medium text-zinc-200">🚨 Alarma MÁXIMA</p>
            <p className="text-[10px] text-zinc-500">Sirena + pantalla flash</p>
          </div>
        </button>

        {/* Close */}
        <button
          onClick={() => setExpanded(false)}
          className="w-full py-2 text-[10px] font-medium text-zinc-600 text-center"
        >
          Cerrar
        </button>
      </div>
    </div>
  );
};

export default QuickActions;
