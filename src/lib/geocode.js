const API_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE = 80;

const cache = new Map();

function cleanKey(parts) {
  return parts.join('|').toLowerCase();
}

function readCache(key) {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

function writeCache(key, value) {
  cache.delete(key);
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
}

async function request(path, { signal } = {}) {
  if (!API_URL) {
    throw new Error('Location search is not configured. Set VITE_API_URL and reload.');
  }
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error("Couldn't search locations. Check your connection and try again.");
  }
  const text = await response.text().catch(() => '');
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    throw new Error(
      payload?.error ||
        payload?.message ||
        "Couldn't search locations right now. Please try again.",
    );
  }
  if (!payload || typeof payload !== 'object') {
    throw new Error('The location search returned an unexpected response. Please try again.');
  }
  return payload;
}

function normalizePlace(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    id: String(raw.id || `${raw.osm_type || 'osm'}-${raw.osm_id || `${lat},${lng}`}`),
    name: String(raw.name || raw.label || ''),
    label: String(raw.label || raw.name || `${lat}, ${lng}`),
    lat,
    lng,
    country: raw.country || null,
    countryCode: raw.countryCode || raw.country_code || null,
    state: raw.state || null,
    city: raw.city || null,
    postcode: raw.postcode || null,
  };
}

/** Worldwide type-ahead search proxied through our server (Photon/OSM). */
export async function searchPlaces(query, { signal } = {}) {
  const trimmed = String(query || '').trim();
  if (trimmed.length < 2) return [];
  const key = `search:${cleanKey([trimmed])}`;
  const cached = readCache(key);
  if (cached !== undefined) return cached;
  const params = new URLSearchParams({ q: trimmed, lang: 'en' });
  const payload = await request(`/api/geocode/search?${params.toString()}`, { signal });
  const places = Array.isArray(payload.results)
    ? payload.results.map(normalizePlace).filter(Boolean)
    : [];
  writeCache(key, places);
  return places;
}

/** Reverse geocode a device location so we can show country emergency numbers. */
export async function reverseGeocode(lat, lng, { signal } = {}) {
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return null;
  const key = `reverse:${Number(lat).toFixed(4)}:${Number(lng).toFixed(4)}`;
  const cached = readCache(key);
  if (cached !== undefined) return cached;
  const params = new URLSearchParams({ lat: String(lat), lng: String(lng), lang: 'en' });
  const payload = await request(`/api/geocode/reverse?${params.toString()}`, { signal });
  const place = normalizePlace(payload.place);
  writeCache(key, place);
  return place;
}
