// Server-side Photon (OpenStreetMap) geocoder proxy.
// Photon supports type-ahead search; we keep traffic polite with a global
// throttle, a bounded TTL cache and conservative query limits, and require
// OpenStreetMap/Photon attribution in the UI.

import http from 'node:http';
import https from 'node:https';

import { HttpError } from './lib.js';

const PHOTON_SEARCH_URL = 'https://photon.komoot.io/api/';
const PHOTON_REVERSE_URL = 'https://photon.komoot.io/reverse';
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

// Node's built-in fetch enables happy-eyeballs autoSelectFamily by default,
// which can stall for the full timeout on hosts where IPv6 is unreachable.
// Using http(s).request with autoSelectFamily disabled keeps geocoding fast
// and predictable, while still honouring the 9s timeout.
function nodeHttpFetch(url, { headers = {}, timeoutMs = 9000 } = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error('Invalid geocoder URL.'));
      return;
    }
    const transport = parsed.protocol === 'http:' ? http : https;
    const req = transport.request(
      parsed,
      {
        method: 'GET',
        headers,
        autoSelectFamily: false,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            req.destroy(new Error('Geocoder response too large.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode,
            json: async () => JSON.parse(body),
          });
        });
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('Geocoder request timed out.')));
    req.on('error', reject);
    req.end();
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function uniqueParts(parts) {
  const out = [];
  for (const part of parts) {
    const text = cleanText(part);
    if (text && !out.some((item) => item.toLowerCase() === text.toLowerCase())) {
      out.push(text);
    }
  }
  return out;
}

function normalizedCountryCode(properties) {
  const code = cleanText(properties?.countrycode || properties?.countryCode).toUpperCase();
  return code.length === 2 ? code : null;
}

function labelFor(properties, fallback = '') {
  const street = uniqueParts([properties?.housenumber, properties?.street]).join(' ');
  const parts = uniqueParts([
    properties?.name,
    street,
    properties?.city || properties?.district || properties?.locality,
    properties?.state,
    properties?.country,
  ]);
  const label = parts.join(', ');
  return label || fallback;
}

function toPlace(feature, index = 0) {
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const lng = Number(coordinates[0]);
  const lat = Number(coordinates[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const properties = feature.properties || {};
  const name = cleanText(properties.name);
  const label = labelFor(properties, name || `${lat}, ${lng}`);
  const osmId = properties.osm_id ?? `${lat},${lng},${index}`;
  return {
    id: `${cleanText(properties.osm_type) || 'osm'}-${osmId}`,
    name: name || label,
    label,
    lat,
    lng,
    country: cleanText(properties.country) || null,
    countryCode: normalizedCountryCode(properties),
    state: cleanText(properties.state) || null,
    city: cleanText(properties.city || properties.district || properties.locality) || null,
    postcode: cleanText(properties.postcode) || null,
  };
}

/**
 * @param {object} [options]
 * @param {Function} [options.fetchImpl]
 * @param {number} [options.minIntervalMs]  minimum gap between upstream calls
 * @param {number} [options.cacheTtlMs]
 * @param {number} [options.maxCacheEntries]
 * @param {Function} [options.now]
 */
export function createPhotonGeocoder({
  fetchImpl = nodeHttpFetch,
  minIntervalMs = 250,
  cacheTtlMs = 6 * 60 * 60 * 1000,
  maxCacheEntries = 500,
  now = () => Date.now(),
} = {}) {
  const cache = new Map();
  let queue = Promise.resolve();
  let lastRequestAt = 0;

  function readCache(key) {
    const entry = cache.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now()) {
      cache.delete(key);
      return undefined;
    }
    // Refresh insertion order for simple LRU-ish eviction.
    cache.delete(key);
    cache.set(key, entry);
    return entry.value;
  }

  function writeCache(key, value) {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, { expiresAt: now() + cacheTtlMs, value });
    while (cache.size > maxCacheEntries) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
  }

  function schedule(work) {
    const run = queue.then(async () => {
      const wait = minIntervalMs - (now() - lastRequestAt);
      if (wait > 0) await delay(wait);
      lastRequestAt = now();
      return work();
    });
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function fetchJson(url) {
    let response;
    try {
      response = await schedule(() =>
        fetchImpl(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'SoteriaER/1.0 (hospital finder geocoder proxy)',
          },
          timeoutMs: 9000,
        }),
      );
    } catch {
      throw new HttpError(502, 'Location search is temporarily unavailable. Please try again.');
    }
    if (!response.ok) {
      throw new HttpError(502, 'Location search is temporarily unavailable. Please try again.');
    }
    try {
      return await response.json();
    } catch {
      throw new HttpError(502, 'The location search returned an unexpected response.');
    }
  }

  async function search(rawQuery, { limit = 5, lang = 'en' } = {}) {
    const query = cleanText(rawQuery);
    if (query.length < 2) return [];
    const safeLimit = Math.min(Math.max(Number(limit) || 5, 1), 8);
    const safeLang = /^[a-z]{2}$/i.test(lang) ? lang.toLowerCase() : 'en';
    const cacheKey = `search:${safeLang}:${safeLimit}:${query.toLowerCase()}`;
    const cached = readCache(cacheKey);
    if (cached !== undefined) return cached;

    const params = new URLSearchParams({
      q: query,
      limit: String(safeLimit),
      lang: safeLang,
    });
    const data = await fetchJson(`${PHOTON_SEARCH_URL}?${params.toString()}`);
    const features = Array.isArray(data?.features) ? data.features : [];
    const places = features
      .map((feature, index) => toPlace(feature, index))
      .filter(Boolean)
      .slice(0, safeLimit);
    writeCache(cacheKey, places);
    return places;
  }

  async function reverse(lat, lng, { lang = 'en' } = {}) {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLng) || nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) {
      throw new HttpError(400, 'lat must be between -90 and 90 and lng between -180 and 180.');
    }
    const safeLang = /^[a-z]{2}$/i.test(lang) ? lang.toLowerCase() : 'en';
    // Round to ~11 m so tiny GPS jitter still benefits from the cache.
    const key = `reverse:${safeLang}:${nLat.toFixed(4)}:${nLng.toFixed(4)}`;
    const cached = readCache(key);
    if (cached !== undefined) return cached;

    const params = new URLSearchParams({
      lat: String(nLat),
      lon: String(nLng),
      lang: safeLang,
      limit: '1',
    });
    const data = await fetchJson(`${PHOTON_REVERSE_URL}?${params.toString()}`);
    const features = Array.isArray(data?.features) ? data.features : [];
    const place = features.length ? toPlace(features[0], 0) : null;
    writeCache(key, place);
    return place;
  }

  return { search, reverse };
}
