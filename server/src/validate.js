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

// Nigeria bounding box, matching the frontend admin form.
function validateLat(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 4 || value > 14) {
    fail('lat must be a number between 4 and 14 (inside Nigeria).');
  }
  return value;
}

function validateLng(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 2 || value > 15) {
    fail('lng must be a number between 2 and 15 (inside Nigeria).');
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
