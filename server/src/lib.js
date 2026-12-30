// Shared helpers: haversine distance, staleness, API serialisation.

export const EARTH_RADIUS_KM = 6371;
export const STALE_AFTER_MS = 30 * 60 * 1000;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Wrap async route handlers so rejections reach the error handler. */
export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function toRad(value) {
  return (value * Math.PI) / 180;
}

export function isValidCoordinate(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/** Great-circle distance in kilometres, or null for invalid coordinates. */
export function haversineKm(lat1, lng1, lat2, lng2) {
  if (!isValidCoordinate(lat1, lng1) || !isValidCoordinate(lat2, lng2)) return null;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isStale(updatedAt, now = Date.now()) {
  const ms = updatedAt ? new Date(updatedAt).getTime() : NaN;
  if (!Number.isFinite(ms)) return true;
  return now - ms > STALE_AFTER_MS;
}

function toFiniteNumber(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * DB row (snake_case) -> public API shape (camelCase).
 * Imported listings keep their dataset identity/location fields unchanged.
 */
export function serializeHospital(row, origin = null, now = Date.now()) {
  const lat = toFiniteNumber(row.lat);
  const lng = toFiniteNumber(row.lng);
  const updatedAt = row.updated_at ?? row.updatedAt ?? null;
  const storedDistance = toFiniteNumber(row.distance_km ?? row.distanceKm);
  const distance =
    storedDistance != null
      ? storedDistance
      : origin && lat != null && lng != null
        ? haversineKm(origin.lat, origin.lng, lat, lng)
        : null;

  return {
    id: row.id != null ? String(row.id) : null,
    name: row.name ? String(row.name) : '',
    phone: row.phone ? String(row.phone) : '',
    lat,
    lng,
    accepting: Boolean(row.accepting),
    beds: Boolean(row.beds),
    oxygen: Boolean(row.oxygen),
    blood: Boolean(row.blood),
    verified: Boolean(row.verified),
    isDemo: Boolean(row.is_demo ?? row.isDemo),
    country: row.country ? String(row.country) : null,
    state: row.state_province ?? row.state ?? null,
    emergencyNumber: row.emergency_number ?? row.emergencyNumber ?? null,
    sourceId: row.source_id ?? row.sourceId ?? null,
    updatedAt,
    distanceKm: distance != null ? Math.round(distance * 100) / 100 : null,
    stale: isStale(updatedAt, now),
  };
}

export function serializeAlert(row) {
  return {
    id: row.id != null ? String(row.id) : null,
    hospitalId: row.hospital_id ?? row.hospitalId ?? null,
    note: row.note ? String(row.note) : '',
    isDemo: Boolean(row.is_demo ?? row.isDemo),
    createdAt: row.created_at ?? row.createdAt ?? null,
  };
}

/**
 * Public ranking: verified listings first, fresh verified statuses before
 * stale/unverified ones, accepting before unavailable, then nearest/name.
 */
export function sortPublicHospitals(hospitals) {
  return [...hospitals].sort((a, b) => {
    if (a.verified !== b.verified) return a.verified ? -1 : 1;
    const aFresh = a.verified && !a.stale;
    const bFresh = b.verified && !b.stale;
    if (aFresh !== bFresh) return aFresh ? -1 : 1;
    if (a.accepting !== b.accepting) return a.accepting ? -1 : 1;
    const da = a.distanceKm ?? Number.POSITIVE_INFINITY;
    const db = b.distanceKm ?? Number.POSITIVE_INFINITY;
    if (da !== db) return da - db;
    return a.name.localeCompare(b.name);
  });
}
