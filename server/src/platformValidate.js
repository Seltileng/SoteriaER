import { createHash } from 'node:crypto';

import { HttpError } from './lib.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_CREDENTIAL_BYTES = 5 * 1024 * 1024;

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

export function rejectUnknownFields(body, allowed) {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) fail(`Unexpected field: "${key}".`);
  }
}

export function validateId(value, label = 'id') {
  const id = String(value ?? '').trim();
  if (!id || id.length > 100 || /\s/.test(id)) fail(`A valid ${label} is required.`);
  return id;
}

function str(value, label, { min = 1, max = 200, optional = false } = {}) {
  if (value === undefined && optional) return undefined;
  if (typeof value !== 'string') fail(`${label} must be a string.`);
  const clean = value.trim();
  if (clean.length < min || clean.length > max) {
    fail(`${label} must be ${min} to ${max} characters.`);
  }
  return clean;
}

function email(value) {
  if (typeof value !== 'string') fail('email must be a string.');
  const clean = value.trim().toLowerCase();
  if (clean.length > 254 || !EMAIL_RE.test(clean)) fail('Enter a valid email address.');
  return clean;
}

function optionalBool(value, label) {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') fail(`${label} must be true or false.`);
  return value;
}

function integer(value, label, { min, max }) {
  if (!Number.isInteger(value) || value < min || value > max) {
    fail(`${label} must be a whole number between ${min} and ${max}.`);
  }
  return value;
}

function isoDate(value, label) {
  if (typeof value !== 'string') fail(`${label} must be an ISO date.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) fail(`${label} must be a valid date.`);
  return date.toISOString();
}

export function validateConsent(body) {
  requireObject(body);
  rejectUnknownFields(body, ['version']);
  return {
    version: body.version === undefined ? '2026-12-29' : str(body.version, 'version', { max: 40 }),
  };
}

export function validateHospitalOnboard(body) {
  requireObject(body);
  rejectUnknownFields(body, ['name', 'phone', 'lat', 'lng']);
  for (const field of ['name', 'phone', 'lat', 'lng']) {
    if (body[field] === undefined) fail(`${field} is required.`);
  }
  const name = str(body.name, 'name', { min: 2, max: 120 });
  const phone = str(body.phone, 'phone', { min: 7, max: 30 });
  if (!Number.isFinite(body.lat) || body.lat < 4 || body.lat > 14) {
    fail('lat must be inside Nigeria (4 to 14).');
  }
  if (!Number.isFinite(body.lng) || body.lng < 2 || body.lng > 15) {
    fail('lng must be inside Nigeria (2 to 15).');
  }
  return { name, phone, lat: body.lat, lng: body.lng };
}

export function validateInvite(body) {
  requireObject(body);
  rejectUnknownFields(body, ['email', 'fullName']);
  return {
    email: email(body.email),
    fullName: str(body.fullName, 'fullName', { min: 2, max: 120 }),
  };
}

export function validateInviteAccept(body) {
  requireObject(body);
  rejectUnknownFields(body, ['token']);
  return { token: str(body.token, 'token', { min: 8, max: 100 }) };
}

export function validateDoctorProfile(body) {
  requireObject(body);
  rejectUnknownFields(body, [
    'fullName',
    'phone',
    'specialty',
    'bio',
    'consultationFeeNgn',
  ]);
  const patch = {};
  if (body.fullName !== undefined) patch.full_name = str(body.fullName, 'fullName', { min: 2, max: 120 });
  if (body.phone !== undefined) patch.phone = str(body.phone, 'phone', { min: 7, max: 30 });
  if (body.specialty !== undefined) patch.specialty = str(body.specialty, 'specialty', { min: 2, max: 120 });
  if (body.bio !== undefined) patch.bio = str(body.bio, 'bio', { min: 0, max: 2000 });
  if (body.consultationFeeNgn !== undefined) {
    const naira = integer(Number(body.consultationFeeNgn), 'consultationFeeNgn', {
      min: 100,
      max: 10_000_000,
    });
    patch.consultation_fee_ngn = naira * 100;
  }
  if (Object.keys(patch).length === 0) fail('No updatable fields were provided.');
  return patch;
}

export function validateCredentialUpload(body) {
  requireObject(body);
  rejectUnknownFields(body, ['fileName', 'dataBase64']);
  const fileName = str(body.fileName, 'fileName', { min: 5, max: 180 });
  if (!/\.pdf$/i.test(fileName)) fail('Credentials must be a PDF file.');
  if (typeof body.dataBase64 !== 'string' || !body.dataBase64) fail('Credential file is required.');
  if (!/^[A-Za-z0-9+/=\s]+$/.test(body.dataBase64)) fail('Credential file is not valid base64.');
  const buffer = Buffer.from(body.dataBase64, 'base64');
  if (buffer.length === 0) fail('Credential file is empty.');
  if (buffer.length > MAX_CREDENTIAL_BYTES) fail('Credential PDF must be 5 MB or smaller.');
  if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    fail('Credential file is not a valid PDF.');
  }
  const safeName = fileName.replace(/[^\w.\-() ]+/g, '_');
  return {
    fileName: safeName,
    buffer,
    sizeBytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
  };
}

export function validateAvailability(body) {
  requireObject(body);
  rejectUnknownFields(body, ['startsAt', 'endsAt']);
  const startsAt = isoDate(body.startsAt, 'startsAt');
  const endsAt = isoDate(body.endsAt, 'endsAt');
  const duration = new Date(endsAt).getTime() - new Date(startsAt).getTime();
  if (duration < 15 * 60_000 || duration > 8 * 60 * 60_000) {
    fail('Availability must last between 15 minutes and 8 hours.');
  }
  if (new Date(startsAt).getTime() <= Date.now()) {
    fail('Availability must be in the future.');
  }
  return { startsAt, endsAt };
}

export function validateAppointmentCreate(body) {
  requireObject(body);
  rejectUnknownFields(body, [
    'doctorId',
    'availabilityId',
    'isEmergency',
    'currency',
    'includeDonation',
    'donationCauseId',
  ]);
  const doctorId = validateId(body.doctorId, 'doctorId');
  const availabilityId = validateId(body.availabilityId, 'availabilityId');
  const isEmergency = optionalBool(body.isEmergency, 'isEmergency') ?? false;
  const currency = body.currency === undefined ? 'NGN' : str(body.currency, 'currency', { max: 3 }).toUpperCase();
  if (!['NGN', 'USD'].includes(currency)) fail('currency must be NGN or USD.');
  const includeDonation = optionalBool(body.includeDonation, 'includeDonation') ?? false;
  let donationCauseId = null;
  if (body.donationCauseId !== undefined && body.donationCauseId !== null && body.donationCauseId !== '') {
    donationCauseId = validateId(body.donationCauseId, 'donationCauseId');
  }
  if (includeDonation && !donationCauseId) fail('Choose a donation cause.');
  if (isEmergency && (includeDonation || donationCauseId)) {
    fail('Emergency consultations are free — no donation is taken.');
  }
  return { doctorId, availabilityId, isEmergency, currency, includeDonation, donationCauseId };
}

export function validateReschedule(body) {
  requireObject(body);
  rejectUnknownFields(body, ['availabilityId']);
  return { availabilityId: validateId(body.availabilityId, 'availabilityId') };
}

export function validateCancel(body) {
  if (body === undefined) return { reason: '' };
  requireObject(body);
  rejectUnknownFields(body, ['reason']);
  return { reason: body.reason === undefined ? '' : str(body.reason, 'reason', { max: 500, min: 0 }) };
}

export function validatePaymentInitialize(body) {
  requireObject(body);
  rejectUnknownFields(body, ['appointmentId']);
  return { appointmentId: validateId(body.appointmentId, 'appointmentId') };
}

export function validatePaymentVerify(body) {
  requireObject(body);
  rejectUnknownFields(body, ['reference']);
  return { reference: str(body.reference, 'reference', { min: 4, max: 160 }) };
}

export function validateRating(body) {
  requireObject(body);
  rejectUnknownFields(body, ['rating', 'comment']);
  const rating = integer(body.rating, 'rating', { min: 1, max: 5 });
  const comment = body.comment === undefined ? '' : str(body.comment, 'comment', { max: 1000, min: 0 });
  return { rating, comment };
}

export function validateNote(body) {
  requireObject(body);
  rejectUnknownFields(body, ['notes']);
  return { notes: str(body.notes, 'notes', { max: 20000, min: 0 }) };
}

export function validatePatientProfile(body) {
  requireObject(body);
  rejectUnknownFields(body, ['fullName', 'phone', 'dateOfBirth', 'bloodGroup', 'medicalHistory']);
  const patch = {};
  if (body.fullName !== undefined) patch.full_name = str(body.fullName, 'fullName', { min: 2, max: 120 });
  if (body.phone !== undefined) patch.phone = str(body.phone, 'phone', { min: 7, max: 30 });
  if (body.dateOfBirth !== undefined) {
    const value = str(body.dateOfBirth, 'dateOfBirth', { min: 10, max: 10 });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('dateOfBirth must be YYYY-MM-DD.');
    patch.date_of_birth = value;
  }
  if (body.bloodGroup !== undefined) {
    patch.blood_group = str(body.bloodGroup, 'bloodGroup', { min: 1, max: 5 });
  }
  if (body.medicalHistory !== undefined) {
    patch.medical_history = str(body.medicalHistory, 'medicalHistory', { max: 10000, min: 0 });
  }
  if (Object.keys(patch).length === 0) fail('No updatable fields were provided.');
  return patch;
}

export function validateReport(body) {
  requireObject(body);
  rejectUnknownFields(body, ['appointmentId', 'category', 'description']);
  const category = str(body.category, 'category', { max: 40 });
  if (!['care_quality', 'payment', 'conduct', 'privacy', 'technical', 'other'].includes(category)) {
    fail('Choose a valid report category.');
  }
  const description = str(body.description, 'description', { min: 5, max: 2000 });
  const appointmentId =
    body.appointmentId === undefined || body.appointmentId === null || body.appointmentId === ''
      ? null
      : validateId(body.appointmentId, 'appointmentId');
  return { appointmentId, category, description };
}

export function validateCause(body) {
  requireObject(body);
  rejectUnknownFields(body, ['name', 'description', 'active']);
  const active = optionalBool(body.active, 'active');
  return {
    name: str(body.name, 'name', { min: 2, max: 100 }),
    description: str(body.description ?? '', 'description', { max: 300, min: 0 }),
    ...(active === undefined ? {} : { active }),
  };
}

export function validateCauseUpdate(body) {
  requireObject(body);
  rejectUnknownFields(body, ['name', 'description', 'active']);
  const patch = {};
  if (body.name !== undefined) patch.name = str(body.name, 'name', { min: 2, max: 100 });
  if (body.description !== undefined) patch.description = str(body.description, 'description', { max: 300, min: 0 });
  if (body.active !== undefined) patch.active = optionalBool(body.active, 'active');
  if (Object.keys(patch).length === 0) fail('No updatable fields were provided.');
  return patch;
}

export function validateDoctorStatus(body) {
  requireObject(body);
  rejectUnknownFields(body, ['status', 'reason']);
  if (!['approved', 'rejected'].includes(body.status)) {
    fail('status must be approved or rejected.');
  }
  const reason = body.reason === undefined ? '' : str(body.reason, 'reason', { max: 500, min: 0 });
  if (body.status === 'rejected' && reason.length < 3) {
    fail('A rejection reason is required.');
  }
  return { status: body.status, reason };
}

export function validateReportUpdate(body) {
  requireObject(body);
  rejectUnknownFields(body, ['status', 'resolutionNote']);
  if (!['open', 'reviewing', 'resolved', 'dismissed'].includes(body.status)) {
    fail('status must be open, reviewing, resolved or dismissed.');
  }
  return {
    status: body.status,
    resolutionNote:
      body.resolutionNote === undefined
        ? ''
        : str(body.resolutionNote, 'resolutionNote', { max: 2000, min: 0 }),
  };
}

export const MAX_DONATION_CAUSES = 10;
export const MAX_CREDENTIAL_BYTES_LIMIT = MAX_CREDENTIAL_BYTES;
