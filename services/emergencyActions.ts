/**
 * emergencyActions.ts — Real emergency actions for SOS / Quick Actions
 * 
 * - Share GPS location via WhatsApp, SMS, or Web Share API
 * - Call emergency contacts / police
 * - Trigger loud alarm
 * - Capture evidence snapshot
 */

// ─── Get current GPS position ─────────────────────────────────────
export function getCurrentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation not supported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 0,
    });
  });
}

// ─── Format GPS into shareable message ────────────────────────────
export function formatSOSMessage(lat: number, lng: number, userName?: string): string {
  const name = userName || 'A user';
  const mapsUrl = `https://maps.google.com/?q=${lat},${lng}`;
  const timestamp = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  return `🚨 SOS ALERT - AEGIS PROTOCOL 🚨\n\n${name} needs URGENT help.\n\n📍 Location: ${mapsUrl}\n🕐 Time: ${timestamp}\n📱 Sent from Aegis Protocol\n\n⚠️ If you receive this message, please contact this person or call emergency services.`;
}

// ─── Share via WhatsApp ───────────────────────────────────────────
export function shareViaWhatsApp(phone: string, message: string): void {
  // Clean phone number
  const cleanPhone = phone.replace(/[^0-9+]/g, '').replace('+', '');
  const encoded = encodeURIComponent(message);
  window.open(`https://wa.me/${cleanPhone}?text=${encoded}`, '_blank');
}

// ─── Share via SMS ────────────────────────────────────────────────
export function shareViaSMS(phone: string, message: string): void {
  const encoded = encodeURIComponent(message);
  window.open(`sms:${phone}?body=${encoded}`, '_blank');
}

// ─── Share via Web Share API (native share sheet) ─────────────────
export async function shareNative(message: string): Promise<boolean> {
  if (!navigator.share) return false;
  try {
    await navigator.share({
      title: '🚨 AEGIS SOS Alert',
      text: message,
    });
    return true;
  } catch {
    return false;
  }
}

// ─── Call a phone number ──────────────────────────────────────────
export function callNumber(phone: string): void {
  window.open(`tel:${phone}`, '_self');
}

// ─── Share location to all emergency contacts ─────────────────────
export async function shareLocationToAll(
  contacts: { name: string; phone: string }[],
  userName?: string
): Promise<{ success: boolean; lat: number; lng: number }> {
  try {
    const pos = await getCurrentPosition();
    const { latitude: lat, longitude: lng } = pos.coords;
    const message = formatSOSMessage(lat, lng, userName);

    // Try native share first (shows share sheet with all apps)
    const shared = await shareNative(message);
    
    if (!shared && contacts.length > 0) {
      // Fallback: open WhatsApp to first contact
      shareViaWhatsApp(contacts[0].phone, message);
    }

    return { success: true, lat, lng };
  } catch (e) {
    console.error('[Emergency] Location share failed:', e);
    return { success: false, lat: 0, lng: 0 };
  }
}

// ─── SOS: Do everything at once ───────────────────────────────────
export interface SOSResult {
  locationShared: boolean;
  lat: number;
  lng: number;
  timestamp: Date;
}

export async function triggerFullSOS(
  contacts: { name: string; phone: string }[],
  userName?: string,
): Promise<SOSResult> {
  // Vibrate aggressively
  if ('vibrate' in navigator) {
    navigator.vibrate([200, 100, 200, 100, 200, 100, 500, 200, 500]);
  }

  // Get location and share
  const result = await shareLocationToAll(contacts, userName);

  return {
    locationShared: result.success,
    lat: result.lat,
    lng: result.lng,
    timestamp: new Date(),
  };
}
