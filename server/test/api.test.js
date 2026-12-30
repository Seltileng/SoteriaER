import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { createApp } from '../src/createApp.js';

// ---- In-memory repository test double (DB-shaped rows: updated_at etc.) ----
function makeRepo() {
  const now = Date.now();
  const hospitals = [
    // Nearer but NOT accepting — must rank after accepting hospitals.
    { id: 'near-closed', name: 'Near Closed', phone: '+234 800 000 0001', lat: 6.52, lng: 3.37, accepting: false, beds: true, oxygen: true, blood: false, verified: true, updated_at: new Date(now - 5 * 60_000).toISOString() },
    // Accepting, ~1.9 km from origin.
    { id: 'far-accepting', name: 'Far Accepting', phone: '+234 800 000 0002', lat: 6.53, lng: 3.38, accepting: true, beds: true, oxygen: true, blood: true, verified: true, updated_at: new Date(now - 10 * 60_000).toISOString() },
    // Accepting and nearest (origin itself).
    { id: 'here-accepting', name: 'Here Accepting', phone: '+234 800 000 0003', lat: 6.5158, lng: 3.3717, accepting: true, beds: false, oxygen: true, blood: false, verified: true, updated_at: new Date(now - 2 * 60_000).toISOString() },
    // Accepting but 90 min old -> stale.
    { id: 'stale-accepting', name: 'Stale Accepting', phone: '+234 800 000 0004', lat: 6.516, lng: 3.372, accepting: true, beds: true, oxygen: false, blood: false, verified: true, updated_at: new Date(now - 90 * 60_000).toISOString() },
    // Unverified -> hidden from public results.
    { id: 'unverified', name: 'Unverified', phone: '+234 800 000 0005', lat: 6.5158, lng: 3.3717, accepting: true, beds: true, oxygen: true, blood: true, verified: false, updated_at: new Date(now).toISOString() },
  ];
  const alerts = [
    { id: 'alert-1', hospital_id: 'here-accepting', note: 'test note', created_at: new Date(now - 60_000).toISOString() },
    { id: 'alert-2', hospital_id: 'far-accepting', note: 'other hospital', created_at: new Date(now).toISOString() },
  ];
  const profiles = {
    'user-staff-1': { user_id: 'user-staff-1', role: 'staff', hospital_id: 'here-accepting' },
    'user-staff-2': { user_id: 'user-staff-2', role: 'staff', hospital_id: 'far-accepting' },
    'user-admin': { user_id: 'user-admin', role: 'admin', hospital_id: null },
  };
  let seq = 100;

  return {
    hospitals,
    alerts,
    async listVerifiedHospitals() {
      return hospitals.filter((h) => h.verified);
    },
    async listAllHospitals() {
      return [...hospitals].sort((a, b) => a.name.localeCompare(b.name));
    },
    async getHospitalById(id) {
      return hospitals.find((h) => h.id === id) ?? null;
    },
    async createHospital(row) {
      const created = { id: `hosp-${++seq}`, ...row, updated_at: new Date().toISOString() };
      hospitals.push(created);
      return created;
    },
    async updateHospital(id, patch) {
      const row = hospitals.find((h) => h.id === id);
      if (!row) return null;
      Object.assign(row, patch, { updated_at: new Date().toISOString() });
      return row;
    },
    async deleteHospital(id) {
      const index = hospitals.findIndex((h) => h.id === id);
      if (index === -1) return false;
      hospitals.splice(index, 1);
      return true;
    },
    async createAlert({ hospital_id, note }) {
      const alert = { id: `alert-${++seq}`, hospital_id, note, created_at: new Date().toISOString() };
      alerts.unshift(alert);
      return alert;
    },
    async listAlertsForHospital(hospitalId) {
      return alerts.filter((a) => a.hospital_id === hospitalId);
    },
    async getProfile(userId) {
      return profiles[userId] ?? null;
    },
  };
}

const TOKENS = {
  'staff-token': { id: 'user-staff-1' },
  'staff2-token': { id: 'user-staff-2' },
  'admin-token': { id: 'user-admin' },
  'orphan-token': { id: 'user-unknown' },
};

async function verifyToken(token) {
  if (!TOKENS[token]) throw new Error('bad token');
  return TOKENS[token];
}

let server;
let base;
const repo = makeRepo();

before(async () => {
  const app = createApp({
    repository: repo,
    verifyToken,
    frontendOrigin: 'http://localhost:5173',
    alertRateLimit: { windowMs: 60_000, max: 4 },
  });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

async function call(path, { method = 'GET', body, token, origin } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (origin) headers.Origin = origin;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
}

test('public hospitals: verified only, fresh statuses first, accepting then distance, stale >30min', async () => {
  const { status, json } = await call('/api/hospitals?lat=6.5158&lng=3.3717');
  assert.equal(status, 200);
  assert.ok(Array.isArray(json));
  assert.deepEqual(
    json.map((h) => h.id),
    ['here-accepting', 'far-accepting', 'near-closed', 'stale-accepting'],
  );
  const here = json[0];
  assert.deepEqual(Object.keys(here).sort(), [
    'accepting', 'beds', 'blood', 'country', 'distanceKm', 'emergencyNumber',
    'id', 'isDemo', 'lat', 'lng', 'name', 'oxygen', 'phone', 'sourceId',
    'stale', 'state', 'updatedAt', 'verified',
  ]);
  assert.equal(here.distanceKm, 0);
  assert.equal(here.stale, false);
  assert.equal(json.find((h) => h.id === 'stale-accepting').stale, true);
  assert.ok(json.find((h) => h.id === 'far-accepting').distanceKm > 1);
});

test('public hospitals: invalid coordinates rejected', async () => {
  assert.equal((await call('/api/hospitals?lat=abc&lng=3')).status, 400);
  assert.equal((await call('/api/hospitals?lat=6.5')).status, 400);
  assert.equal((await call('/api/hospitals?lat=999&lng=3')).status, 400);
  const noCoords = await call('/api/hospitals');
  assert.equal(noCoords.status, 200);
  assert.equal(noCoords.json[0].distanceKm, null);
});

test('alerts: create, validation, unknown/personal fields, 404, rate limit', async () => {
  const ok = await call('/api/alerts', {
    method: 'POST',
    body: { hospitalId: 'here-accepting', note: '2 victims, arriving in 15 minutes' },
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.hospitalId, 'here-accepting');
  assert.ok(!('hospital_id' in ok.json));

  const personal = await call('/api/alerts', {
    method: 'POST',
    body: { hospitalId: 'here-accepting', note: 'x', patientName: 'Jane' },
  });
  assert.equal(personal.status, 400);

  const missing = await call('/api/alerts', {
    method: 'POST',
    body: { hospitalId: 'no-such-hospital', note: '' },
  });
  assert.equal(missing.status, 404);

  const tooLong = await call('/api/alerts', {
    method: 'POST',
    body: { hospitalId: 'here-accepting', note: 'x'.repeat(241) },
  });
  assert.equal(tooLong.status, 400);

  // Rate limit is 4/min in this test app and the requests above used
  // all 4 slots, so the next alert is rejected.
  const limited = await call('/api/alerts', {
    method: 'POST',
    body: { hospitalId: 'here-accepting', note: 'again' },
  });
  assert.equal(limited.status, 429);
});

test('auth: staff/admin routes require a valid token and profile', async () => {
  assert.equal((await call('/api/staff/hospital')).status, 401);
  assert.equal((await call('/api/staff/hospital', { token: 'garbage' })).status, 401);
  assert.equal((await call('/api/staff/hospital', { token: 'orphan-token' })).status, 403);
  assert.equal((await call('/api/staff/hospital', { token: 'admin-token' })).status, 403);
});

test('staff: own hospital only, patch refreshes updatedAt, alerts scoped', async () => {
  const mine = await call('/api/staff/hospital', { token: 'staff-token' });
  assert.equal(mine.status, 200);
  assert.equal(mine.json.id, 'here-accepting');

  const other = await call('/api/staff/hospital', { token: 'staff2-token' });
  assert.equal(other.json.id, 'far-accepting');

  const patched = await call('/api/staff/hospital', {
    method: 'PATCH',
    token: 'staff-token',
    body: { accepting: false, beds: true },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.accepting, false);
  assert.equal(patched.json.stale, false);

  // Staff cannot edit identity fields or another hospital via body fields.
  const sneaky = await call('/api/staff/hospital', {
    method: 'PATCH',
    token: 'staff-token',
    body: { phone: '+234 800 111 2222' },
  });
  assert.equal(sneaky.status, 400);
  const wrongType = await call('/api/staff/hospital', {
    method: 'PATCH',
    token: 'staff-token',
    body: { accepting: 'yes' },
  });
  assert.equal(wrongType.status, 400);

  const alerts = await call('/api/staff/alerts', { token: 'staff-token' });
  assert.equal(alerts.status, 200);
  assert.ok(alerts.json.every((a) => a.hospitalId === 'here-accepting'));
  assert.ok(alerts.json.length >= 1);
});

test('admin: list, create, patch, delete; staff forbidden; validation', async () => {
  assert.equal((await call('/api/admin/hospitals')).status, 401);
  assert.equal((await call('/api/admin/hospitals', { token: 'staff-token' })).status, 403);

  const listed = await call('/api/admin/hospitals', { token: 'admin-token' });
  assert.equal(listed.status, 200);
  assert.ok(listed.json.some((h) => h.id === 'unverified' && h.verified === false));

  const forbidden = await call('/api/admin/hospitals', {
    method: 'POST',
    token: 'staff-token',
    body: { name: 'X Hospital', phone: '+234 800 000 9999', lat: 6.5, lng: 3.3 },
  });
  assert.equal(forbidden.status, 403);

  const badCoords = await call('/api/admin/hospitals', {
    method: 'POST',
    token: 'admin-token',
    body: { name: 'X Hospital', phone: '+234 800 000 9999', lat: 91, lng: 3.3 },
  });
  assert.equal(badCoords.status, 400);
  const badLng = await call('/api/admin/hospitals', {
    method: 'POST',
    token: 'admin-token',
    body: { name: 'X Hospital', phone: '+234 800 000 9999', lat: 50, lng: 181 },
  });
  assert.equal(badLng.status, 400);
  const london = await call('/api/admin/hospitals', {
    method: 'POST',
    token: 'admin-token',
    body: { name: 'Worldwide Test Hospital', phone: '+44 20 0000 0000', lat: 51.5074, lng: -0.1278 },
  });
  assert.equal(london.status, 201);
  assert.equal(london.json.lat, 51.5074);
  await call(`/api/admin/hospitals/${london.json.id}`, {
    method: 'DELETE',
    token: 'admin-token',
  });

  const created = await call('/api/admin/hospitals', {
    method: 'POST',
    token: 'admin-token',
    body: {
      name: 'New Test Hospital', phone: '+234 800 000 9999',
      lat: 6.5, lng: 3.3, accepting: true, verified: true,
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.name, 'New Test Hospital');
  const id = created.json.id;

  const patched = await call(`/api/admin/hospitals/${id}`, {
    method: 'PATCH',
    token: 'admin-token',
    body: { verified: false },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.verified, false);

  const removed = await call(`/api/admin/hospitals/${id}`, {
    method: 'DELETE',
    token: 'admin-token',
  });
  assert.equal(removed.status, 204);

  const gone = await call(`/api/admin/hospitals/${id}`, {
    method: 'DELETE',
    token: 'admin-token',
  });
  assert.equal(gone.status, 404);
});

test('CORS: only the frontend origin is allowed', async () => {
  const allowed = await call('/api/hospitals', { origin: 'http://localhost:5173' });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');

  const denied = await call('/api/hospitals', { origin: 'https://evil.example' });
  assert.equal(denied.status, 403);
  assert.notEqual(denied.headers.get('access-control-allow-origin'), 'https://evil.example');
});
