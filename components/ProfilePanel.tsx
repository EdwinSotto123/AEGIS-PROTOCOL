import React, { useState } from 'react';
import { EnvironmentContext } from '../services/contextEngine';

interface Contact {
  name: string;
  phone: string;
}

interface ProfilePanelProps {
  contacts: Contact[];
  onContactsChange: (contacts: Contact[]) => void;
  envContext?: EnvironmentContext | null;
}

const ProfilePanel: React.FC<ProfilePanelProps> = ({ contacts, onContactsChange, envContext }) => {
  const [userName, setUserName] = useState(() => localStorage.getItem('aegis_username') || 'Aegis User');
  const [bloodType, setBloodType] = useState(() => localStorage.getItem('aegis_blood') || 'O+');
  const [allergies, setAllergies] = useState(() => localStorage.getItem('aegis_allergies') || 'None');
  const [editingContact, setEditingContact] = useState<number | null>(null);
  const [addingContact, setAddingContact] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editingProfile, setEditingProfile] = useState(false);

  const saveProfile = (name: string, blood: string, allergy: string) => {
    localStorage.setItem('aegis_username', name);
    localStorage.setItem('aegis_blood', blood);
    localStorage.setItem('aegis_allergies', allergy);
    setUserName(name);
    setBloodType(blood);
    setAllergies(allergy);
    setEditingProfile(false);
  };

  const addContact = () => {
    if (!newName.trim() || !newPhone.trim()) return;
    onContactsChange([...contacts, { name: newName.trim(), phone: newPhone.trim() }]);
    setNewName('');
    setNewPhone('');
    setAddingContact(false);
  };

  const removeContact = (idx: number) => {
    onContactsChange(contacts.filter((_, i) => i !== idx));
  };

  const startEditContact = (idx: number) => {
    setEditingContact(idx);
    setEditName(contacts[idx].name);
    setEditPhone(contacts[idx].phone);
  };

  const saveEditContact = () => {
    if (editingContact === null || !editName.trim() || !editPhone.trim()) return;
    const updated = [...contacts];
    updated[editingContact] = { name: editName.trim(), phone: editPhone.trim() };
    onContactsChange(updated);
    setEditingContact(null);
  };

  return (
    <div className="px-4 pt-4 pb-4 space-y-4">
      {/* Profile Header */}
      <div className="card p-5 flex flex-col items-center text-center fade-in">
        <div className="w-16 h-16 rounded-full bg-zinc-800 border border-zinc-700/50 flex items-center justify-center mb-3">
          <span className="text-2xl font-bold text-zinc-400">{userName[0]?.toUpperCase() || 'U'}</span>
        </div>
        {editingProfile ? (
          <div className="w-full space-y-2">
            <input
              value={userName}
              onChange={e => setUserName(e.target.value)}
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700/50 rounded-lg text-sm text-zinc-200 text-center"
              placeholder="Your name"
            />
            <button onClick={() => saveProfile(userName, bloodType, allergies)} className="w-full py-2 bg-indigo-500/10 text-indigo-400 rounded-lg text-xs font-semibold border border-indigo-500/15">
              Save
            </button>
          </div>
        ) : (
          <>
            <h2 className="text-lg font-bold text-zinc-100">{userName}</h2>
            <div className="flex items-center gap-1.5 mt-1">
              <div className={`w-1.5 h-1.5 rounded-full pulse-dot ${
                envContext && envContext.riskScore > 60 ? 'bg-red-500' :
                envContext && envContext.riskScore > 30 ? 'bg-amber-500' :
                'bg-emerald-500'
              }`} />
              <span className={`text-xs font-medium ${
                envContext && envContext.riskScore > 60 ? 'text-red-400' :
                envContext && envContext.riskScore > 30 ? 'text-amber-400' :
                'text-emerald-400'
              }`}>{envContext ? `${envContext.riskLevel.charAt(0).toUpperCase() + envContext.riskLevel.slice(1)} · ${envContext.timeOfDay}` : 'Protected'}</span>
            </div>
            <button onClick={() => setEditingProfile(true)} className="mt-2 text-[10px] text-indigo-400 font-medium">✏️ Edit profile</button>
          </>
        )}
      </div>

      {/* Context Card */}
      {envContext && (
        <div className="card p-3 fade-in border border-zinc-800/40">
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div className="flex items-center gap-1.5 text-zinc-400">
              <span>📍</span>{envContext.locationInfo?.neighborhood || envContext.locationInfo?.district || 'GPS...'}
            </div>
            <div className="flex items-center gap-1.5 text-zinc-400">
              <span>{envContext.isDark ? '🌙' : '☀️'}</span>{envContext.timeOfDay}
            </div>
            <div className="flex items-center gap-1.5 text-zinc-400">
              <span>🔋</span>{envContext.battery !== null ? `${envContext.battery}%` : '--'}
            </div>
            <div className="flex items-center gap-1.5 text-zinc-400">
              <span>⚡</span>Risk {envContext.riskScore}/100
            </div>
          </div>
        </div>
      )}

      {/* Medical Info */}
      <div className="fade-in-d1">
        <h3 className="text-sm font-semibold text-zinc-400 mb-2.5">Medical Info</h3>
        <div className="card divide-y divide-zinc-800/50">
          <div className="flex justify-between items-center px-4 py-3">
            <span className="text-sm text-zinc-400">Blood Type</span>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-red-400">{bloodType}</span>
              {editingProfile && (
                <select value={bloodType} onChange={e => setBloodType(e.target.value)}
                  className="bg-zinc-800 text-zinc-300 text-xs px-2 py-1 rounded border border-zinc-700/50"
                >
                  {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map(bt => (
                    <option key={bt} value={bt}>{bt}</option>
                  ))}
                </select>
              )}
            </div>
          </div>
          <div className="flex justify-between items-center px-4 py-3">
            <span className="text-sm text-zinc-400">Allergies</span>
            {editingProfile ? (
              <input value={allergies} onChange={e => setAllergies(e.target.value)}
                className="bg-zinc-800 text-zinc-300 text-xs px-2 py-1 rounded border border-zinc-700/50 w-32 text-right"
              />
            ) : (
              <span className="text-sm text-zinc-300">{allergies}</span>
            )}
          </div>
        </div>
        <p className="text-[11px] text-zinc-600 mt-1.5 px-1">Sent to emergency services during SOS</p>
      </div>

      {/* Guardian Angels — Editable */}
      <div className="fade-in-d2">
        <h3 className="text-sm font-semibold text-zinc-400 mb-2.5">Guardian Angels</h3>
        <div className="card divide-y divide-zinc-800/50">
          {contacts.map((c, i) => (
            <div key={i}>
              {editingContact === i ? (
                <div className="px-4 py-3 space-y-2">
                  <input value={editName} onChange={e => setEditName(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700/50 rounded-lg text-sm text-zinc-200"
                    placeholder="Name"
                  />
                  <input value={editPhone} onChange={e => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700/50 rounded-lg text-sm text-zinc-200"
                    placeholder="Phone"
                  />
                  <div className="flex gap-2">
                    <button onClick={saveEditContact} className="flex-1 py-2 text-xs font-semibold text-emerald-400 bg-emerald-500/10 rounded-lg border border-emerald-500/15">
                      ✓ Save
                    </button>
                    <button onClick={() => setEditingContact(null)} className="flex-1 py-2 text-xs font-semibold text-zinc-400 bg-zinc-800 rounded-lg border border-zinc-700/50">
                      Cancel
                    </button>
                    <button onClick={() => { removeContact(i); setEditingContact(null); }} className="py-2 px-3 text-xs font-semibold text-red-400 bg-red-500/10 rounded-lg border border-red-500/15">
                      🗑️
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center text-sm font-medium text-zinc-400">
                      {c.name[0]}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-200">{c.name}</p>
                      <p className="text-xs text-zinc-500">{c.phone}</p>
                    </div>
                  </div>
                  <button onClick={() => startEditContact(i)} className="text-[10px] text-indigo-400 font-medium px-2 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/15">
                    ✏️
                  </button>
                </div>
              )}
            </div>
          ))}

          {/* Add new contact */}
          {addingContact ? (
            <div className="px-4 py-3 space-y-2">
              <input value={newName} onChange={e => setNewName(e.target.value)}
                className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700/50 rounded-lg text-sm text-zinc-200"
                placeholder="Contact name"
              />
              <input value={newPhone} onChange={e => setNewPhone(e.target.value)}
                className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700/50 rounded-lg text-sm text-zinc-200"
                placeholder="+51 999 888 777"
              />
              <div className="flex gap-2">
                <button onClick={addContact} className="flex-1 py-2 text-xs font-semibold text-emerald-400 bg-emerald-500/10 rounded-lg border border-emerald-500/15">
                  ✓ Add
                </button>
                <button onClick={() => { setAddingContact(false); setNewName(''); setNewPhone(''); }} className="flex-1 py-2 text-xs font-semibold text-zinc-400 bg-zinc-800 rounded-lg border border-zinc-700/50">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setAddingContact(true)}
              className="w-full py-3 text-sm font-medium text-indigo-400 text-center active:bg-zinc-800/50 transition-colors rounded-b-2xl"
            >
              + Add Contact
            </button>
          )}
        </div>
      </div>

      {/* Disarm PIN */}
      <div className="fade-in-d3">
        <h3 className="text-sm font-semibold text-zinc-400 mb-2.5">Disarm PIN</h3>
        <div className="card px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-sm text-zinc-300 font-mono tracking-[0.3em]">••••••</p>
            <p className="text-[11px] text-zinc-600 mt-0.5">Required to deactivate the app</p>
          </div>
          <button className="text-xs font-medium text-indigo-400 px-3 py-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/15 active:scale-[0.97] transition-transform">
            Change
          </button>
        </div>
      </div>

      {/* About */}
      <div className="card px-4 py-3.5 flex items-center gap-3 fade-in-d4">
        <div className="w-9 h-9 rounded-lg bg-zinc-800 flex items-center justify-center border border-zinc-700/50">
          <svg className="w-4 h-4 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
          </svg>
        </div>
        <div>
          <p className="text-sm font-semibold text-zinc-200">Aegis Protocol <span className="text-zinc-600 font-normal">v2.0</span></p>
          <p className="text-[11px] text-zinc-600">Powered by Google Gemini AI · Dynamic Context</p>
        </div>
      </div>
    </div>
  );
};

export default ProfilePanel;
