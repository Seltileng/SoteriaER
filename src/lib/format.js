function toDate(value) {
  if (value instanceof Date) return value;
  if (value == null || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "just now", "4 min ago", "2 hr ago", "3 days ago", or a short date. */
export function formatRelativeTime(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) return 'Time unknown';

  const diffMs = now - date.getTime();
  if (diffMs < 45_000) return 'just now';

  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;

  return date.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

export function formatTime(value) {
  const date = toDate(value);
  if (!date) return '—';
  return date.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' });
}

export function formatDistance(km) {
  if (km == null || !Number.isFinite(Number(km))) return '—';
  const value = Number(km);
  if (value < 1) {
    const metres = Math.max(10, Math.round((value * 1000) / 10) * 10);
    return `${metres} m`;
  }
  if (value < 10) return `${value.toFixed(1)} km`;
  return `${Math.round(value)} km`;
}

/**
 * Extract the first dialable token. Dataset emergency numbers can be display
 * strings like "112 / 15 (Amb) / 17 (Police)"; the raw value stays on screen,
 * while the call action uses the first number.
 */
export function dialableNumber(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const first = raw.split('/')[0].trim();
  const match = first.match(/\+?\d[\d\s().-]*/);
  if (!match) return '';
  return match[0].replace(/[^\d+]/g, '');
}

export function telHref(phone) {
  const cleaned = dialableNumber(phone) || String(phone || '').replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : '';
}

export function directionsUrl(hospital, origin) {
  const params = new URLSearchParams({ api: '1', travelmode: 'driving' });

  if (Number.isFinite(hospital.lat) && Number.isFinite(hospital.lng)) {
    params.set('destination', `${hospital.lat},${hospital.lng}`);
  } else {
    params.set('destination', hospital.name);
  }

  if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
    params.set('origin', `${origin.lat},${origin.lng}`);
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function firstNameFromEmail(email) {
  if (!email) return 'there';
  const raw = String(email).split('@')[0].split(/[._-]/)[0];
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'there';
}
