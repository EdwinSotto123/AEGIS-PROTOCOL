export enum ProtocolType {
  DISPATCH = 'DISPATCH',
  OVERWATCH = 'OVERWATCH',
  K9 = 'K9',
  FAMILY = 'FAMILY'
}

/** When FAMILY protocol is triggered via FakeCall, identifies who's "calling" */
export type FakeCallerType = 'mama' | 'papa' | 'policia' | null;

export interface ProtocolConfig {
  id: ProtocolType;
  label: string;
  subLabel: string;
  icon: string;
  color: string;
  prompt: string;
  voiceName: string;
}

export interface ThreatData {
  lat: number;
  lng: number;
  level: number;
}

export enum AppView {
  HOME = 'HOME',
  INTEL = 'INTEL',
  CONFIG = 'CONFIG',
  EVIDENCE = 'EVIDENCE',
  PROFILE = 'PROFILE'
}

export interface IncidentRecord {
  id: string;
  timestamp: Date;
  type: ProtocolType | 'SOS';
  duration: number;
  location: string;
  hasAudio: boolean;
  hasVideo: boolean;
  cloudStatus: 'uploaded' | 'uploading' | 'pending';
}

export interface UserProfile {
  name: string;
  bloodType: string;
  allergies: string[];
  emergencyContacts: { name: string; phone: string }[];
  disarmPin: string;
}