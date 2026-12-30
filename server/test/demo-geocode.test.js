import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { createApp } from '../src/createApp.js';
import { createPhotonGeocoder } from '../src/geocode.js';

const now = Date.now();
const hospitals = [
  { id: 'real-london', name: 'Real London Hospital', phone: '+44 20 0000 0001', lat: 51.5074, lng: -0.1278, accepting: true, beds: true, oxygen: true, blood: true, verified: true, is_demo: false, updated_at: new Date(now).toISOString() },
  { id: 'demo-london', name: 'Demo Hospital - United Kingdom', phone: '+00 0000 0000', lat: 51.5074, lng: -0.1278, accepting: true, beds: true, oxygen: true, blood: true, verified: true, is_demo: true, updated_at: new Date(now).toISOString() },
  { id: 'real-sydney', name: 'Real Sydney Hospital', phone: '+61 2 0000 0001', lat: -33.8688, lng: 151.2093, accepting: true, beds: true, oxygen: true, blood: true, verified: true, is_demo: false, updated_at: new Date(now).toISOString() },
];
const alerts = [];
const profiles = {
  'demo-user': { user_id: 'demo-user', role: 'user', is_demo: true },
  'real-user': { user_id: 'real-user', role: 'user', is_demo: false },
};
const tokens = {
  'demo-token': { id: 'demo-user' },
  'real-token': { id: 'real-user' },
};
const repo = {
  hospitals,
  alerts,
  profiles,
  async listVerifiedHospitals() {
    return hospitals.filter((h) => h.verified);
  },
  async getHospitalById(id) {
    return hospitals.find((h) => h.id === id) || null;
  },
  async createAlert(row) {
    const alert = { id: `alert-${alerts.length + 1}`, ...row, created_at: new Date().toISOString() };
    alerts.unshift(alert);
    return alert;
  },
  async getProfile(id) {
    return profiles[id] || null;
  },
};

const calls = [];
const geocoder = {
  async search(q) {
    calls.push(`search:${q}`);
    return [{
      id: 'node-1',
      name: 'Lagos',
      label: 'Lagos, Nigeria',
      lat: 6.5244,
      lng: 3.3792,
      country: 'Nigeria',
      countryCode: 'NG',
    }];
  },
  async reverse(lat, lng) {
    calls.push(`reverse:${lat},${lng}`);
    return { id: 'node-1', name: 'London', label: 'London, United Kingdom', lat, lng, country: 'United Kingdom', countryCode: 'GB' };
  },
};

let server;
let base;

before(async () => {
  const app = createApp({
    repository: repo,
    verifyToken: async (token) => {
      if (!tokens[token]) throw new Error('bad token');
      return tokens[token];
    },
    geocoder,
    alertRateLimit: { windowMs: 60_000, max: 10 },
  });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

test('real and demo hospitals are never mixed', async () => {
  const real = await call('/api/hospitals?lat=51.5074&lng=-0.1278');
  assert.equal(real.status, 200);
  assert.deepEqual(real.json.map((h) => h.id).sort(), ['real-london', 'real-sydney']);
  assert.ok(real.json.every((h) => h.isDemo === false));

  const realAccount = await call('/api/hospitals?lat=51.5074&lng=-0.1278', { token: 'real-token' });
  assert.ok(realAccount.json.every((h) => h.isDemo === false));

  const demoExplicit = await call('/api/hospitals?demo=1&lat=51.5074&lng=-0.1278');
  assert.deepEqual(demoExplicit.json.map((h) => h.id), ['demo-london']);
  assert.equal(demoExplicit.json[0].isDemo, true);

  // A demo account is forced into demo-only mode even without ?demo=1.
  const demoAccount = await call('/api/hospitals?lat=51.5074&lng=-0.1278', { token: 'demo-token' });
  assert.deepEqual(demoAccount.json.map((h) => h.id), ['demo-london']);
  assert.equal(demoAccount.json[0].isDemo, true);
});

test('worldwide nearby sorting works across hemispheres', async () => {
  const sydney = await call('/api/hospitals?lat=-33.8688&lng=151.2093');
  assert.equal(sydney.status, 200);
  assert.equal(sydney.json[0].id, 'real-sydney');
  assert.ok(sydney.json[0].distanceKm < 1);
  assert.ok(sydney.json.find((h) => h.id === 'real-london').distanceKm > 15000);
});

test('demo alerts never target or mix with real hospitals', async () => {
  const realAlertToDemo = await call('/api/alerts', {
    method: 'POST',
    body: { hospitalId: 'demo-london', note: 'should fail in real mode' },
  });
  assert.equal(realAlertToDemo.status, 404);

  const demoAlertToReal = await call('/api/alerts?demo=1', {
    method: 'POST',
    body: { hospitalId: 'real-london', note: 'should fail in demo mode' },
  });
  assert.equal(demoAlertToReal.status, 404);

  const demoAlert = await call('/api/alerts?demo=1', {
    method: 'POST',
    body: { hospitalId: 'demo-london', note: 'demo note' },
  });
  assert.equal(demoAlert.status, 201);
  assert.equal(demoAlert.json.isDemo, true);
  assert.equal(alerts[0].is_demo, true);
  assert.equal(alerts[0].hospital_id, 'demo-london');

  const realAlert = await call('/api/alerts', {
    method: 'POST',
    body: { hospitalId: 'real-london', note: 'real note' },
  });
  assert.equal(realAlert.status, 201);
  assert.equal(realAlert.json.isDemo, false);
  assert.equal(alerts[0].is_demo, false);
});

test('geocode proxy: validation, attribution, search and reverse', async () => {
  assert.equal((await call('/api/geocode/search?q=a')).status, 400);
  assert.equal((await call(`/api/geocode/search?q=${'a'.repeat(121)}`)).status, 400);
  assert.equal((await call('/api/geocode/reverse?lat=51.5')).status, 400);
  assert.equal((await call('/api/geocode/reverse?lat=999&lng=0')).status, 400);

  const search = await call('/api/geocode/search?q=Lagos');
  assert.equal(search.status, 200);
  assert.equal(search.json.results[0].countryCode, 'NG');
  assert.match(search.json.attribution.text, /OpenStreetMap/);

  const reverse = await call('/api/geocode/reverse?lat=51.5074&lng=-0.1278');
  assert.equal(reverse.status, 200);
  assert.equal(reverse.json.place.countryCode, 'GB');
});

test('photon geocoder caches repeated searches and normalizes labels', async () => {
  let fetches = 0;
  let clock = 1000;
  const client = createPhotonGeocoder({
    minIntervalMs: 0,
    now: () => clock,
    fetchImpl: async (url) => {
      fetches += 1;
      if (String(url).includes('/reverse')) {
        return {
          ok: true,
          json: async () => ({
            features: [{
              geometry: { coordinates: [3.3792, 6.5244] },
              properties: { osm_type: 'N', osm_id: 42, name: 'Lagos', city: 'Lagos', country: 'Nigeria', countrycode: 'NG' },
            }],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          features: [{
            geometry: { coordinates: [3.3792, 6.5244] },
            properties: { osm_type: 'N', osm_id: 42, name: 'Lagos', city: 'Lagos', state: 'Lagos', country: 'Nigeria', countrycode: 'NG' },
          }],
        }),
      };
    },
  });

  const first = await client.search('Lagos');
  const second = await client.search('lagos');
  assert.equal(fetches, 1);
  assert.deepEqual(first, second);
  assert.equal(first[0].label, 'Lagos, Nigeria');
  assert.equal(first[0].countryCode, 'NG');

  const place = await client.reverse(6.5244, 3.3792);
  assert.equal(place.countryCode, 'NG');
  const cachedReverse = await client.reverse(6.5244, 3.3792);
  assert.equal(cachedReverse.id, place.id);
  assert.equal(fetches, 2);

  clock += 7 * 60 * 60 * 1000;
  await client.search('Lagos');
  assert.equal(fetches, 3);
});
