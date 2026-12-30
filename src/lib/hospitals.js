import { STALE_AFTER_MINUTES } from './config';

function toBool(value) {
  if (typeof value === 'string') return value.toLowerCase() === 'true' || value === '1';
  return Boolean(value);
}

function toFiniteNumber(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * Accepts either a bare hospital or the shapes APIs commonly wrap it in.
 * We keep this tolerant so a harmless response-shape difference does not
 * blank the page during an emergency.
 */
export function normalizeHospital(raw, now = Date.now()) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const lat = toFiniteNumber(source.lat);
  const lng = toFiniteNumber(source.lng);
  const updatedAt = source.updatedAt ?? source.updated_at ?? null;
  const updatedMs = updatedAt ? new Date(updatedAt).getTime() : NaN;
  const computedStale =
    Number.isFinite(updatedMs) && now - updatedMs > STALE_AFTER_MINUTES * 60_000;

  return {
    id:
      source.id != null
        ? String(source.id)
        : `${String(source.name || 'hospital')}-${lat ?? 'x'}-${lng ?? 'x'}`,
    name: source.name ? String(source.name) : 'Unnamed hospital',
    phone: source.phone ? String(source.phone) : '',
    lat,
    lng,
    accepting: toBool(source.accepting),
    beds: toBool(source.beds),
    oxygen: toBool(source.oxygen),
    blood: toBool(source.blood),
    verified: toBool(source.verified),
    isDemo: toBool(source.isDemo ?? source.is_demo),
    updatedAt,
    distanceKm: toFiniteNumber(source.distanceKm ?? source.distance_km),
    stale: typeof source.stale === 'boolean' ? source.stale : computedStale,
  };
}

/** Handles `[...]`, `{ hospitals: [...] }` and `{ data: [...] }`. */
export function normalizeHospitals(payload, now = Date.now()) {
  let list = payload;
  if (payload && !Array.isArray(payload)) {
    list = payload.hospitals ?? payload.data ?? payload.results ?? [];
  }
  if (!Array.isArray(list)) return [];
  return list.map((item) => normalizeHospital(item, now));
}

export function normalizeAlerts(payload) {
  let list = payload;
  if (payload && !Array.isArray(payload)) {
    list = payload.alerts ?? payload.data ?? [];
  }
  if (!Array.isArray(list)) return [];

  return list
    .map((raw) => {
      const source = raw && typeof raw === 'object' ? raw : {};
      return {
        id: source.id != null ? String(source.id) : `${source.createdAt || 'alert'}-${source.note || ''}`,
        hospitalId: source.hospitalId != null ? String(source.hospitalId) : null,
        note: source.note ? String(source.note) : '',
        createdAt: source.createdAt ?? source.created_at ?? null,
        isDemo: toBool(source.isDemo ?? source.is_demo),
        patientName: source.patientName ?? source.patient_name ?? null,
        severity: source.severity ?? null,
      };
    })
    .sort((a, b) => {
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return bTime - aTime;
    });
}

/**
 * - "accepting":   confirmed by a recent staff update
 * - "unconfirmed": staff previously said accepting, but the update is stale
 * - "closed":      not accepting emergencies (fresh or stale)
 */
export function availabilityOf(hospital) {
  if (!hospital.accepting) return 'closed';
  return hospital.stale ? 'unconfirmed' : 'accepting';
}

export const AVAILABILITY_LABEL = {
  accepting: 'Accepting emergencies',
  unconfirmed: 'Unconfirmed',
  closed: 'Not accepting',
};

function rankBucket(hospital) {
  if (hospital.accepting && !hospital.stale) return 0;
  if (hospital.accepting && hospital.stale) return 1;
  return 2;
}

function numericDistance(hospital) {
  return Number.isFinite(hospital.distanceKm) ? hospital.distanceKm : Number.POSITIVE_INFINITY;
}

/**
 * Confirmed-accepting hospitals first, then unconfirmed ones, then hospitals
 * that are not accepting. Each group is sorted by distance, nearest first.
 */
export function rankHospitals(hospitals) {
  return [...hospitals].sort((a, b) => {
    const bucketDiff = rankBucket(a) - rankBucket(b);
    if (bucketDiff !== 0) return bucketDiff;

    const distanceDiff = numericDistance(a) - numericDistance(b);
    if (distanceDiff !== 0) return distanceDiff;

    return a.name.localeCompare(b.name);
  });
}

export function summarizeHospitals(ranked) {
  return ranked.reduce(
    (summary, hospital) => {
      summary[availabilityOf(hospital)] += 1;
      return summary;
    },
    { accepting: 0, unconfirmed: 0, closed: 0 },
  );
}
