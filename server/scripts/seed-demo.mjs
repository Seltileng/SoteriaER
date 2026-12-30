// Seed worldwide demo hospitals + exactly three demo accounts.
// Idempotent. Uses the server-only service role key from server/.env.
// Demo credentials are read from (or generated into) the repo-root .env and
// are intentionally never printed to stdout/stderr.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createClient } from '@supabase/supabase-js';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(serverDir, '..');
const rootEnvPath = join(repoRoot, '.env');
const serverEnvPath = join(serverDir, '.env');

function readEnvFile(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      out[trimmed.slice(0, eq).trim()] = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

function writeEnvUpdates(path, updates) {
  const original = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const lines = original.split(/\r?\n/);
  const pending = new Map(Object.entries(updates));
  const next = lines.map((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (match && pending.has(match[1])) {
      const value = pending.get(match[1]);
      pending.delete(match[1]);
      return `${match[1]}=${value}`;
    }
    return line;
  });
  if (pending.size > 0) {
    if (next.length && next[next.length - 1] !== '') next.push('');
    for (const [key, value] of pending) next.push(`${key}=${value}`);
  }
  writeFileSync(path, next.join('\n'), { mode: 0o600 });
}

function randomPassword() {
  // 32+ characters with upper/lower/digit/symbol so Supabase's strong
  // password policy is satisfied without relying on a fixed value.
  return `${randomBytes(24).toString('base64url')}Aa9!`;
}

function randomDemoEmail(role) {
  return `soteria.demo.${role}.${randomBytes(8).toString('hex')}@example.com`;
}

function loadCountries() {
  const path = join(repoRoot, 'shared', 'countries.json');
  const data = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(data.countries) || data.countries.length !== 249) {
    throw new Error('shared/countries.json must contain 249 countries.');
  }
  return data.countries;
}

const CREDENTIAL_KEYS = [
  ['doctor', ['DEMO_DOCTOR_EMAIL', 'DEMO_DOCTOR_PASSWORD']],
  ['staff', ['DEMO_STAFF_EMAIL', 'DEMO_STAFF_PASSWORD']],
  ['user', ['DEMO_USER_EMAIL', 'DEMO_USER_PASSWORD']],
];

async function ensureEnvCredentials() {
  const existing = readEnvFile(rootEnvPath);
  const updates = {};
  for (const [role, [emailKey, passwordKey]] of CREDENTIAL_KEYS) {
    if (!existing[emailKey]) updates[emailKey] = randomDemoEmail(role);
    if (!existing[passwordKey]) updates[passwordKey] = randomPassword();
  }
  if (Object.keys(updates).length > 0) {
    writeEnvUpdates(rootEnvPath, updates);
  }
  return readEnvFile(rootEnvPath);
}

async function findAuthUser(supabase, email) {
  const target = email.toLowerCase();
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data?.users || [];
    const found = users.find((u) => String(u.email || '').toLowerCase() === target);
    if (found) return found;
    if (users.length < 1000) break;
  }
  return null;
}

async function ensureAuthUser(supabase, { email, password, fullName }) {
  const existing = await findAuthUser(supabase, email);
  if (existing) {
    const { data, error } = await supabase.auth.admin.updateUserById(existing.id, {
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, demo: true },
    });
    if (error) throw error;
    return data.user;
  }
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, demo: true },
  });
  if (error) throw error;
  return data.user;
}

async function upsertDemoHospitals(supabase, countries) {
  const rows = countries.map((country) => ({
    name: `Demo Hospital - ${country.name}`,
    phone: '+00 0000 0000',
    lat: country.lat,
    lng: country.lng,
    accepting: true,
    beds: true,
    oxygen: true,
    blood: true,
    verified: true,
    is_demo: true,
    updated_at: new Date().toISOString(),
  }));

  const names = rows.map((row) => row.name);
  const existing = [];
  for (let i = 0; i < names.length; i += 100) {
    const chunk = names.slice(i, i + 100);
    const { data, error } = await supabase
      .from('hospitals')
      .select('id,name')
      .in('name', chunk);
    if (error) throw error;
    existing.push(...(data || []));
  }
  const existingByName = new Map(existing.map((row) => [row.name, row]));
  const toInsert = rows.filter((row) => !existingByName.has(row.name));
  const toUpdate = rows
    .filter((row) => existingByName.has(row.name))
    .map((row) => ({ ...row, id: existingByName.get(row.name).id }));

  for (let i = 0; i < toInsert.length; i += 100) {
    const chunk = toInsert.slice(i, i + 100);
    const { error } = await supabase.from('hospitals').insert(chunk);
    if (error) throw error;
  }
  for (let i = 0; i < toUpdate.length; i += 50) {
    const chunk = toUpdate.slice(i, i + 50);
    const { error } = await supabase.from('hospitals').upsert(chunk, { onConflict: 'id' });
    if (error) throw error;
  }

  const { data: allDemo, error } = await supabase
    .from('hospitals')
    .select('id,name')
    .eq('is_demo', true);
  if (error) throw error;
  return allDemo || [];
}

async function main() {
  const serverEnv = readEnvFile(serverEnvPath);
  const url = process.env.SUPABASE_URL || serverEnv.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || serverEnv.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in server/.env.');
  }
  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const rootEnv = await ensureEnvCredentials();
  const countries = loadCountries();
  const demoHospitals = await upsertDemoHospitals(supabase, countries);
  if (demoHospitals.length < 249) {
    throw new Error(`Expected at least 249 demo hospitals, found ${demoHospitals.length}.`);
  }
  const sharedHospital = demoHospitals.find((h) => h.name === 'Demo Hospital - Nigeria');
  if (!sharedHospital) throw new Error('Demo Hospital - Nigeria was not created.');

  const accounts = {
    doctor: {
      email: rootEnv.DEMO_DOCTOR_EMAIL,
      password: rootEnv.DEMO_DOCTOR_PASSWORD,
      fullName: 'Demo Doctor',
      role: 'doctor',
    },
    staff: {
      email: rootEnv.DEMO_STAFF_EMAIL,
      password: rootEnv.DEMO_STAFF_PASSWORD,
      fullName: 'Demo Hospital Staff',
      role: 'staff',
    },
    user: {
      email: rootEnv.DEMO_USER_EMAIL,
      password: rootEnv.DEMO_USER_PASSWORD,
      fullName: 'Demo Patient',
      role: 'user',
    },
  };

  const users = {};
  for (const [key, account] of Object.entries(accounts)) {
    users[key] = await ensureAuthUser(supabase, account);
  }

  const profileRows = [
    {
      user_id: users.doctor.id,
      role: 'doctor',
      full_name: accounts.doctor.fullName,
      phone: '0000000000',
      email: accounts.doctor.email,
      hospital_id: sharedHospital.id,
      is_demo: true,
    },
    {
      user_id: users.staff.id,
      role: 'staff',
      full_name: accounts.staff.fullName,
      phone: '0000000000',
      email: accounts.staff.email,
      hospital_id: sharedHospital.id,
      is_demo: true,
    },
    {
      user_id: users.user.id,
      role: 'user',
      full_name: accounts.user.fullName,
      phone: '0000000000',
      email: accounts.user.email,
      hospital_id: null,
      is_demo: true,
    },
  ];
  const { error: profileError } = await supabase
    .from('profiles')
    .upsert(profileRows, { onConflict: 'user_id' });
  if (profileError) throw profileError;

  const { error: doctorError } = await supabase.from('doctor_profiles').upsert(
    {
      user_id: users.doctor.id,
      email: accounts.doctor.email,
      full_name: accounts.doctor.fullName,
      phone: '0000000000',
      specialty: 'General practice (demo)',
      bio: 'Demo doctor account for testing SoteriaER. Not a real clinician.',
      hospital_id: sharedHospital.id,
      consultation_fee_ngn: 500000,
      status: 'approved',
      rejection_reason: '',
      is_demo: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (doctorError) throw doctorError;

  const { error: patientError } = await supabase
    .from('patient_profiles')
    .upsert({ user_id: users.user.id, is_demo: true, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (patientError) throw patientError;

  // A few future slots so the demo doctor can be booked during testing.
  const now = new Date();
  const slots = [];
  for (let day = 1; day <= 3; day += 1) {
    for (const hour of [9, 14]) {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + day, hour, 0, 0));
      const end = new Date(start.getTime() + 30 * 60_000);
      slots.push({
        doctor_id: users.doctor.id,
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        created_at: new Date().toISOString(),
        is_demo: true,
      });
    }
  }
  const { error: slotError } = await supabase
    .from('doctor_availability')
    .upsert(slots, { onConflict: 'doctor_id,starts_at', ignoreDuplicates: true });
  if (slotError) throw slotError;

  // Make sure no stale demo profile from a previous credential rotation
  // remains alongside the three current demo accounts.
  const keepIds = new Set(profileRows.map((row) => row.user_id));
  const { data: demoProfiles, error: listError } = await supabase
    .from('profiles')
    .select('user_id')
    .eq('is_demo', true);
  if (listError) throw listError;
  for (const row of demoProfiles || []) {
    if (!keepIds.has(row.user_id)) {
      await supabase.auth.admin.deleteUser(row.user_id).catch(() => {});
    }
  }

  // Keep demo flag on any rows that refer to the shared demo hospital.
  console.log(`Seeded ${demoHospitals.length} demo hospitals and 3 demo accounts.`);
  console.log('Demo credentials are stored only in the gitignored root .env file.');
}

main().catch((error) => {
  // Never include env values in errors.
  console.error(`Demo seed failed: ${error?.message || 'unknown error'}`);
  process.exit(1);
});
