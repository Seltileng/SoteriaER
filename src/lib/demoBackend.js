import { haversineKm } from './geo';
import {
  DEMO_ACCOUNTS,
  DEMO_SESSION_KEY,
  DEMO_STAFF_HOSPITAL_ID,
  DEMO_STORAGE_KEY,
  buildSeedDatabase,
} from './demoData';

export const DEMO_EVENT = 'soteriaer:demo-change';
export const DEMO_AUTH_EVENT = 'soteriaer:demo-auth';

const DEMO_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const STALE_AFTER_MS = 90 * 60 * 1000;

let memoryDb = null;
let memorySession = null;

function isBrowser() {
  return typeof window !== 'undefined';
}

function notify(eventName = DEMO_EVENT) {
  if (isBrowser()) window.dispatchEvent(new CustomEvent(eventName));
}

function isUsableDb(db) {
  if (!db || !Array.isArray(db.hospitals) || !Array.isArray(db.alerts)) return false;
  const seededAt = new Date(db.seededAt).getTime();
  return Number.isFinite(seededAt) && Date.now() - seededAt < DEMO_MAX_AGE_MS;
}

function writeDb(db, { announce = true } = {}) {
  memoryDb = db;
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Storage can be unavailable (private mode, quota). The in-memory copy still works.
  }
  if (announce) notify();
}

function readDb() {
  let stored = null;
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    stored = null;
  }

  const candidate = stored || memoryDb;
  if (isUsableDb(candidate)) return candidate;

  const seeded = buildSeedDatabase();
  writeDb(seeded, { announce: false });
  return seeded;
}

function withDerivedFields(hospital, origin) {
  const updatedMs = hospital.updatedAt ? new Date(hospital.updatedAt).getTime() : NaN;
  const computedStale =
    Number.isFinite(updatedMs) && Date.now() - updatedMs > STALE_AFTER_MS;
  const stale = Boolean(hospital.stale) || computedStale;
  const distanceKm =
    origin && Number.isFinite(hospital.lat) && Number.isFinite(hospital.lng)
      ? haversineKm(origin.lat, origin.lng, hospital.lat, hospital.lng)
      : null;

  return {
    ...hospital,
    stale,
    distanceKm: distanceKm != null ? Math.round(distanceKm * 100) / 100 : null,
  };
}

function delay(ms = 240) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function demoError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function makeId(prefix) {
  const random =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  return `${prefix}-${random}`;
}

export async function demoListHospitals({ lat, lng } = {}) {
  await delay();
  const db = readDb();
  const origin =
    Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  return db.hospitals.map((hospital) => withDerivedFields(hospital, origin));
}

export async function demoCreateAlert({ hospitalId, note }) {
  await delay(320);
  const db = readDb();
  const hospital = db.hospitals.find((item) => item.id === hospitalId);
  if (!hospital) throw demoError('That hospital is no longer listed.', 404);

  const alert = {
    id: makeId('alert'),
    hospitalId,
    note: typeof note === 'string' ? note.trim() : '',
    createdAt: new Date().toISOString(),
  };
  db.alerts.unshift(alert);
  writeDb(db);
  return alert;
}

export async function demoGetStaffHospital(staffHospitalId = DEMO_STAFF_HOSPITAL_ID) {
  await delay(180);
  const db = readDb();
  const hospital = db.hospitals.find((item) => item.id === staffHospitalId);
  if (!hospital) throw demoError('No hospital is linked to this staff account.', 404);
  return withDerivedFields(hospital, null);
}

export async function demoUpdateStaffHospital(patch, staffHospitalId = DEMO_STAFF_HOSPITAL_ID) {
  await delay(300);
  const db = readDb();
  const hospital = db.hospitals.find((item) => item.id === staffHospitalId);
  if (!hospital) throw demoError('No hospital is linked to this staff account.', 404);

  for (const key of ['accepting', 'beds', 'oxygen', 'blood']) {
    if (typeof patch[key] === 'boolean') hospital[key] = patch[key];
  }
  hospital.updatedAt = new Date().toISOString();
  hospital.stale = false;
  writeDb(db);
  return withDerivedFields(hospital, null);
}

export async function demoGetStaffAlerts(staffHospitalId = DEMO_STAFF_HOSPITAL_ID) {
  await delay(160);
  const db = readDb();
  return db.alerts
    .filter((alert) => alert.hospitalId === staffHospitalId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function demoAdminCreateHospital(payload) {
  await delay(320);
  const db = readDb();
  const hospital = {
    id: makeId('hosp'),
    name: payload.name,
    phone: payload.phone,
    lat: payload.lat,
    lng: payload.lng,
    accepting: Boolean(payload.accepting),
    beds: Boolean(payload.beds),
    oxygen: Boolean(payload.oxygen),
    blood: Boolean(payload.blood),
    verified: Boolean(payload.verified),
    updatedAt: new Date().toISOString(),
    stale: false,
  };
  db.hospitals.push(hospital);
  writeDb(db);
  return withDerivedFields(hospital, null);
}

export async function demoAdminUpdateHospital(id, patch) {
  await delay(280);
  const db = readDb();
  const hospital = db.hospitals.find((item) => item.id === id);
  if (!hospital) throw demoError('That hospital could not be found.', 404);

  for (const key of ['name', 'phone', 'lat', 'lng']) {
    if (patch[key] !== undefined) hospital[key] = patch[key];
  }
  for (const key of ['accepting', 'beds', 'oxygen', 'blood', 'verified']) {
    if (typeof patch[key] === 'boolean') hospital[key] = patch[key];
  }
  writeDb(db);
  return withDerivedFields(hospital, null);
}

export async function demoAdminDeleteHospital(id) {
  await delay(300);
  const db = readDb();
  const index = db.hospitals.findIndex((item) => item.id === id);
  if (index === -1) throw demoError('That hospital could not be found.', 404);

  db.hospitals.splice(index, 1);
  db.alerts = db.alerts.filter((alert) => alert.hospitalId !== id);
  writeDb(db);
  return null;
}

/* ----------------------------- Sample auth ----------------------------- */

function buildDemoSession(account) {
  return {
    access_token: `sample-token-${account.role}`,
    token_type: 'bearer',
    demo: true,
    user: {
      id: `sample-${account.role}`,
      email: account.email,
      app_metadata: { role: account.role, provider: 'demo' },
      user_metadata: { role: account.role, full_name: account.label },
    },
  };
}

export function demoGetSession() {
  let session = memorySession;
  try {
    const raw = localStorage.getItem(DEMO_SESSION_KEY);
    if (raw) session = JSON.parse(raw);
  } catch {
    // Fall through to memory session.
  }
  if (!session?.user?.email) return null;
  // Only accept unchanged sample accounts so a stale session cannot grant access.
  const account = DEMO_ACCOUNTS.find(
    (item) => item.email === session.user.email && item.role === session.user.app_metadata?.role,
  );
  if (account) return buildDemoSession(account);
  const registered = readRegisteredUsers().find(
    (item) => item.email === session.user.email && item.confirmed,
  );
  if (registered) return buildRegisteredSession(registered);
  return null;
}

export function demoUpdateProfile({ fullName, phone }) {
  const session = demoGetSession();
  if (!session?.user?.email) throw new Error('You are signed out. Please sign in again.');
  const users = readRegisteredUsers();
  const registered = users.find((item) => item.email === session.user.email);
  if (registered) {
    registered.fullName = String(fullName || '').trim();
    registered.phone = phone ? String(phone).trim() : null;
    writeRegisteredUsers(users);
  }
  const next = buildDemoSessionFromEmail(session.user.email, fullName, phone);
  memorySession = next;
  try {
    localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(next));
  } catch {
    // Memory session still holds.
  }
  notify(DEMO_AUTH_EVENT);
  return next;
}

function buildDemoSessionFromEmail(email, fullName, phone) {
  const account = DEMO_ACCOUNTS.find((item) => item.email === email);
  if (account) {
    const session = buildDemoSession(account);
    session.user.user_metadata = {
      ...session.user.user_metadata,
      full_name: fullName || account.label,
      phone: phone || null,
    };
    return session;
  }
  const registered = readRegisteredUsers().find((item) => item.email === email);
  return buildRegisteredSession({
    ...(registered || {}),
    email,
    fullName: fullName || registered?.fullName || '',
    phone: phone ?? registered?.phone ?? null,
  });
}

export function demoSignIn(email, password) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const override = readPasswordOverrides()[normalizedEmail]?.password;
  const registered = readRegisteredUsers().find((item) => item.email === normalizedEmail);
  if (registered && !DEMO_ACCOUNTS.some((item) => item.email === normalizedEmail)) {
    if (!registered.confirmed) {
      throw new Error('This email has not been confirmed yet. Check your inbox for the confirmation link.');
    }
    if (override ? override !== password : registered.password !== password) {
      throw new Error('Email or password is incorrect. In sample mode, use one of the sample accounts shown below.');
    }
    const session = buildRegisteredSession(registered);
    memorySession = session;
    try {
      localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(session));
    } catch {
      // Memory session still keeps this tab signed in.
    }
    notify(DEMO_AUTH_EVENT);
    return session;
  }
  const account = DEMO_ACCOUNTS.find((item) => item.email === normalizedEmail);
  const effectivePassword = override || account?.password;
  if (!account || effectivePassword !== password) {
    throw new Error(
      'Email or password is incorrect. In sample mode, use one of the sample accounts shown below.',
    );
  }

  const session = buildDemoSession(account);
  memorySession = session;
  try {
    localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Memory session still keeps this tab signed in.
  }
  notify(DEMO_AUTH_EVENT);
  return session;
}

const DEMO_REGISTERED_KEY = 'soteriaer_demo_registered_users_v1';
const DEMO_RESET_KEY = 'soteriaer_demo_reset_v1';

function readRegisteredUsers() {
  try {
    const raw = localStorage.getItem(DEMO_REGISTERED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRegisteredUsers(users) {
  try {
    localStorage.setItem(DEMO_REGISTERED_KEY, JSON.stringify(users));
  } catch {
    // Sample-only persistence; the in-memory session still works this tab.
  }
}

function readPasswordOverrides() {
  try {
    const raw = localStorage.getItem(DEMO_RESET_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function buildRegisteredSession(user) {
  return {
    access_token: 'sample-token-user',
    token_type: 'bearer',
    demo: true,
    user: {
      id: user.id,
      email: user.email,
      app_metadata: { role: 'user', provider: 'demo' },
      user_metadata: { role: 'user', full_name: user.fullName, phone: user.phone || null },
    },
  };
}

/** Sample-mode sign-up: pending until "confirmed" on the check-email page. */
export function demoSignUp({ fullName, email, password }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const taken =
    DEMO_ACCOUNTS.some((item) => item.email === normalizedEmail) ||
    readRegisteredUsers().some((item) => item.email === normalizedEmail);
  if (taken) {
    throw new Error('An account with this email already exists. Try logging in instead.');
  }
  const users = readRegisteredUsers();
  users.push({
    id: makeId('sample-user'),
    fullName: String(fullName || '').trim(),
    email: normalizedEmail,
    // Demo only, in this browser — never used in live mode.
    password,
    phone: null,
    confirmed: false,
  });
  writeRegisteredUsers(users);
  return { needsConfirmation: true };
}

export function demoResendConfirmation(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  // Sample mode sends no email; the check-email page simulates confirmation.
  return readRegisteredUsers().some((item) => item.email === normalizedEmail);
}

export function demoConfirmPending(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const users = readRegisteredUsers();
  const user = users.find((item) => item.email === normalizedEmail);
  if (!user) throw new Error('No sample sign-up found for that email. Please sign up again.');
  user.confirmed = true;
  writeRegisteredUsers(users);
  const session = buildRegisteredSession(user);
  memorySession = session;
  try {
    localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Memory session still keeps this tab signed in.
  }
  notify(DEMO_AUTH_EVENT);
  return session;
}

export function demoRequestPasswordReset(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  // Deliberately no signal about whether the email exists (same rule as live).
  const overrides = readPasswordOverrides();
  overrides[normalizedEmail] = { requested: true, password: overrides[normalizedEmail]?.password || null };
  try {
    localStorage.setItem(DEMO_RESET_KEY, JSON.stringify(overrides));
  } catch {
    // Nothing to persist.
  }
  return true;
}

export function demoResetPassword(email, newPassword) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const overrides = readPasswordOverrides();
  if (!overrides[normalizedEmail]?.requested) {
    throw new Error('This reset link is invalid or has expired. Request a new one.');
  }
  overrides[normalizedEmail] = { requested: false, password: newPassword };
  try {
    localStorage.setItem(DEMO_RESET_KEY, JSON.stringify(overrides));
  } catch {
    // Nothing to persist.
  }
  const users = readRegisteredUsers();
  const registered = users.find((item) => item.email === normalizedEmail);
  if (registered) {
    registered.password = newPassword;
    writeRegisteredUsers(users);
  }
  // Force a fresh login with the new password.
  demoSignOut();
  return true;
}

export function demoSignOut() {
  memorySession = null;
  try {
    localStorage.removeItem(DEMO_SESSION_KEY);
  } catch {
    // Nothing else to clear.
  }
  notify(DEMO_AUTH_EVENT);
  notify();
}
