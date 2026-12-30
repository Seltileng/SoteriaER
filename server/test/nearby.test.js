import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { createApp } from '../src/createApp.js';
import { haversineKm } from '../src/lib.js';

const now = Date.now();
const hospitals = [
  {
    id: 'listed-leeds', source_id: 'HOSP-1', name: 'Listed Leeds Hospital',
    phone: null, emergency_number: '999 / 112', country: 'United Kingdom',
    state_province: 'England', lat: 53.8008, lng: -1.5491,
    accepting: false, beds: false, oxygen: false, blood: false,
    verified: false, is_demo: false, updated_at: new Date(now).toISOString(),
  },
  {
    id: 'verified-london', source_id: null, name: 'Verified London Hospital',
    phone: '+44 20 0000 0000', emergency_number: null, country: 'United Kingdom',
    state_province: 'England', lat: 51.5074, lng: -0.1278,
    accepting: true, beds: true, oxygen: true, blood: true,
    verified: true, is_demo: false, updated_at: new Date(now).toISOString(),
  },
  {
    id: 'listed-paris', source_id: 'HOSP-2', name: 'Listed Paris Hospital',
    phone: null, emergency_number: '112', country: 'France',
    state_province: 'Ile-de-France', lat: 48.8566, lng: 2.3522,
    accepting: false, beds: false, oxygen: false, blood: false,
    verified: false, is_demo: false, updated_at: new Date(now - 90 * 60_000).toISOString(),
  },
  {
    id: 'demo-london', source_id: null, name: 'Demo Hospital - United Kingdom',
    phone: '+00 0000 0000', emergency_number: null, country: null,
    state_province: null, lat: 51.5074, lng: -0.1278,
    accepting: true, beds: true, oxygen: true, blood: true,
    verified: true, is_demo: true, updated_at: new Date(now).toISOString(),
  },
];

const repo = {
  async listVerifiedHospitals() {
    return hospitals.filter((h) => h.verified);
  },
  async getHospitalById(id) {
    return hospitals.find((h) => h.id === id) || null;
  },
  async getProfile() {
    return null;
  },
  async createAlert() {
    throw new Error('alerts must not be created for unverified listings');
  },
  async listNearbyHospitals({ demo = false, bounds = null, origin = null, radiusM = null, page = 1, pageSize = 100 } = {}) {
    let rows = hospitals
      .filter((h) => h.is_demo === Boolean(demo))
      .filter((h) => h.verified || h.source_id);
    if (bounds) {
      rows = rows.filter((h) =>
        h.lat >= bounds.south && h.lat <= bounds.north &&
        (bounds.west <= bounds.east
          ? h.lng >= bounds.west && h.lng <= bounds.east
          : h.lng >= bounds.west || h.lng <= bounds.east));
    }
    if (origin && radiusM != null) {
      rows = rows.filter((h) => haversineKm(origin.lat, origin.lng, h.lat, h.lng) * 1000 <= radiusM);
    }
    rows = rows.map((h) => ({
      ...h,
      distance_km: origin ? haversineKm(origin.lat, origin.lng, h.lat, h.lng) : null,
    }));
    const start = (page - 1) * pageSize;
    return { rows: rows.slice(start, start + pageSize), total: rows.length };
  },
};

let server;
let base;

before(async () => {
  const app = createApp({
    repository: repo,
    verifyToken: async () => { throw new Error('no auth in this test'); },
  });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

test('nearby: validation requires bounds or origin and bounded pagination', async () => {
  assert.equal((await call('/api/hospitals/nearby')).status, 400);
  assert.equal((await call('/api/hospitals/nearby?bounds=abc')).status, 400);
  assert.equal((await call('/api/hospitals/nearby?bounds=60,-10,50,10')).status, 400);
  assert.equal((await call('/api/hospitals/nearby?lat=51&lng=0&page=0')).status, 400);
  assert.equal((await call('/api/hospitals/nearby?lat=51&lng=0&pageSize=1001')).status, 400);
  assert.equal((await call('/api/hospitals/nearby?lat=51&lng=0&pageSize=2001')).status, 400);
  assert.equal((await call('/api/hospitals/nearby?lat=51&lng=0&radiusKm=0')).status, 400);
});

test('nearby: bounds-filtered paginated real listings include unknown imports', async () => {
  const uk = await call('/api/hospitals/nearby?bounds=49,-8,55,2&lat=51.5&lng=-0.1&page=1&pageSize=1');
  assert.equal(uk.status, 200);
  assert.equal(uk.json.total, 2);
  assert.equal(uk.json.hasMore, true);
  assert.equal(uk.json.page, 1);
  assert.equal(uk.json.pageSize, 1);
  assert.equal(uk.json.hospitals.length, 1);

  const all = await call('/api/hospitals/nearby?bounds=49,-8,55,2&lat=51.5&lng=-0.1&pageSize=10');
  assert.equal(all.status, 200);
  assert.equal(all.json.total, 2);
  assert.ok(all.json.hospitals.every((h) => h.isDemo === false));
  const listed = all.json.hospitals.find((h) => h.id === 'listed-leeds');
  assert.equal(listed.verified, false);
  assert.equal(listed.emergencyNumber, '999 / 112');
  assert.equal(listed.country, 'United Kingdom');
  assert.equal(listed.state, 'England');
  assert.equal(listed.sourceId, 'HOSP-1');
  assert.ok(Number.isFinite(listed.distanceKm));

  const demo = await call('/api/hospitals/nearby?bounds=49,-8,55,2&demo=1');
  assert.equal(demo.status, 200);
  assert.deepEqual(demo.json.hospitals.map((h) => h.id), ['demo-london']);
  assert.equal(demo.json.hospitals[0].isDemo, true);
});

test('nearby: radius limits results and unverified listings cannot receive alerts', async () => {
  const london = await call('/api/hospitals/nearby?lat=51.5074&lng=-0.1278&radiusKm=100');
  assert.equal(london.status, 200);
  assert.deepEqual(london.json.hospitals.map((h) => h.id), ['verified-london']);

  const blocked = await call('/api/alerts', {
    method: 'POST',
    body: { hospitalId: 'listed-leeds', note: 'do not alert unclaimed listing' },
  });
  assert.equal(blocked.status, 404);
});
