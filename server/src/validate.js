// Strict input validation. Unknown fields are rejected everywhere —
// in particular alerts accept no personal/victim details, by design.

import { HttpError, isValidCoordinate } from './lib.js';

function fail(message) {
  throw new HttpError(400, message);
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

export function requireObject(body) {
  if (!isPlainObject(body)) fail('Request body must be a JSON object.');
  return body;
}

/** Reject any key not in `allowed`. */
export function rejectUnknownFields(body, allowed) {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) fail(`Unexpected field: "${key}".`);
  }
}

export function parseCoordinateQuery(query) {
  const { lat, lng } = query ?? {};
  if (lat === undefined && lng === undefined) return null;
  if (lat === undefined || lng === undefined) {
    fail('Both lat and lng are required.');
  }
  // Reject arrays / objects / empty strings from ?lat[]=.. style abuse.
  if (typeof lat !== 'string' || typeof lng !== 'string' || !lat.trim() || !lng.trim()) {
    fail('lat and lng must be numbers.');
  }
  const parsedLat = Number(lat);
  const parsedLng = Number(lng);
  if (!isValidCoordinate(parsedLat, parsedLng)) {
    fail('lat must be between -90 and 90 and lng between -180 and 180.');
  }
  return { lat: parsedLat, lng: parsedLng };
}

export function parseNearbyQuery(query) {
  const q = query ?? {};
  let bounds = null;
  if (q.bounds !== undefined) {
    if (typeof q.bounds !== 'string') fail('bounds must be south,west,north,east.');
    const parts = q.bounds.split(',').map((part) => part.trim());
    if (parts.length !== 4 || parts.some((part) => !part)) {
      fail('bounds must be south,west,north,east.');
    }
    const [south, west, north, east] = parts.map(Number);
    if (![south, west, north, east].every(Number.isFinite)) {
      fail('bounds must be south,west,north,east.');
    }
    if (south < -90 || north > 90 || south > north) fail('bounds latitude is invalid.');
    if (west < -180 || west > 180 || east < -180 || east > 180) fail('bounds longitude is invalid.');
    bounds = { south, west, north, east };
  }

  const origin = parseCoordinateQuery(q);
  if (!bounds && !origin) fail('Provide bounds or both lat and lng.');

  let radiusM = null;
  if (q.radiusKm !== undefined) {
    if (typeof q.radiusKm !== 'string' || !q.radiusKm.trim()) {
      fail('radiusKm must be a number.');
    }
    const radiusKm = Number(q.radiusKm);
    if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 20000) {
      fail('radiusKm must be between 0 and 20000.');
    }
    radiusM = radiusKm * 1000;
  } else if (!bounds && origin) {
    radiusM = 250_000;
  }

  let page = 1;
  if (q.page !== undefined) {
    if (typeof q.page !== 'string' || !/^\d+$/.test(q.page.trim())) fail('page must be a positive integer.');
    page = Number(q.page);
    if (!Number.isSafeInteger(page) || page < 1) fail('page must be a positive integer.');
  }
  let pageSize = 100;
  if (q.pageSize !== undefined) {
    if (typeof q.pageSize !== 'string' || !/^\d+$/.test(q.pageSize.trim())) {
      fail('pageSize must be an integer.');
    }
    pageSize = Number(q.pageSize);
    // PostgREST caps a single RPC response at 1000 rows; keep pages at or
    // below that so offset pagination never skips rows.
    if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1000) {
      fail('pageSize must be between 1 and 1000.');
    }
  }
  return { bounds, origin, radiusM, page, pageSize };
}

export function validateHospitalId(param) {
  const id = String(param ?? '').trim();
  if (!id || id.length > 64 || /\s/.test(id)) fail('A valid hospital id is required.');
  return id;
}

function validateName(value) {
  if (typeof value !== 'string') fail('name must be a string.');
  const name = value.trim();
  if (name.length < 2 || name.length > 120) fail('name must be 2 to 120 characters.');
  return name;
}

function validatePhone(value) {
  if (typeof value !== 'string') fail('phone must be a string.');
  const phone = value.trim();
  const digits = phone.replace(/\D/g, '');
  if (!/^\+?[0-9\s()-]+$/.test(phone)) fail('phone contains invalid characters.');
  if (digits.length < 7 || digits.length > 15) {
    fail('phone must contain 7 to 15 digits.');
  }
  return phone;
}

// Worldwide coordinates, matching the frontend hospital forms.
function validateLat(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -90 || value > 90) {
    fail('lat must be a number between -90 and 90.');
  }
  return value;
}

function validateLng(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -180 || value > 180) {
    fail('lng must be a number between -180 and 180.');
  }
  return value;
}

function validateBoolean(value, field) {
  if (typeof value !== 'boolean') fail(`${field} must be true or false.`);
  return value;
}

const HOSPITAL_FIELDS = {
  name: validateName,
  phone: validatePhone,
  lat: validateLat,
  lng: validateLng,
  accepting: (v) => validateBoolean(v, 'accepting'),
  beds: (v) => validateBoolean(v, 'beds'),
  oxygen: (v) => validateBoolean(v, 'oxygen'),
  blood: (v) => validateBoolean(v, 'blood'),
  verified: (v) => validateBoolean(v, 'verified'),
};

/** Full payload for admin create. Booleans default to false. */
export function validateCreateHospital(body) {
  requireObject(body);
  rejectUnknownFields(body, Object.keys(HOSPITAL_FIELDS));
  for (const required of ['name', 'phone', 'lat', 'lng']) {
    if (body[required] === undefined) fail(`${required} is required.`);
  }
  return {
    name: validateName(body.name),
    phone: validatePhone(body.phone),
    lat: validateLat(body.lat),
    lng: validateLng(body.lng),
    accepting: body.accepting === undefined ? false : validateBoolean(body.accepting, 'accepting'),
    beds: body.beds === undefined ? false : validateBoolean(body.beds, 'beds'),
    oxygen: body.oxygen === undefined ? false : validateBoolean(body.oxygen, 'oxygen'),
    blood: body.blood === undefined ? false : validateBoolean(body.blood, 'blood'),
    verified: body.verified === undefined ? false : validateBoolean(body.verified, 'verified'),
  };
}

/** Partial payload for admin update. */
export function validateUpdateHospital(body) {
  requireObject(body);
  rejectUnknownFields(body, Object.keys(HOSPITAL_FIELDS));
  const patch = {};
  for (const [key, validate] of Object.entries(HOSPITAL_FIELDS)) {
    if (body[key] !== undefined) patch[key] = validate(body[key]);
  }
  if (Object.keys(patch).length === 0) fail('No updatable fields were provided.');
  return patch;
}

const STAFF_FIELDS = ['accepting', 'beds', 'oxygen', 'blood'];

/** Staff may only change their own hospital's reported status. */
export function validateStaffPatch(body) {
  requireObject(body);
  rejectUnknownFields(body, STAFF_FIELDS);
  const patch = {};
  for (const field of STAFF_FIELDS) {
    if (body[field] !== undefined) patch[field] = validateBoolean(body[field], field);
  }
  if (Object.keys(patch).length === 0) fail('No updatable fields were provided.');
  return patch;
}

export const MAX_NOTE_LENGTH = 240;

/**
 * Alert payload: { hospitalId, note? } — nothing else.
 * No victim names or other personal details are collected or stored.
 */
export function validateAlert(body) {
  requireObject(body);
  rejectUnknownFields(body, ['hospitalId', 'note']);
  if (typeof body.hospitalId !== 'string' || !body.hospitalId.trim()) {
    fail('hospitalId is required.');
  }
  const hospitalId = body.hospitalId.trim();
  if (hospitalId.length > 64 || /\s/.test(hospitalId)) {
    fail('hospitalId is invalid.');
  }
  let note = '';
  if (body.note !== undefined) {
    if (typeof body.note !== 'string') fail('note must be a string.');
    note = body.note.trim();
    if (note.length > MAX_NOTE_LENGTH) {
      fail(`note must be at most ${MAX_NOTE_LENGTH} characters.`);
    }
  }
  return { hospitalId, note };
}
