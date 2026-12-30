// Import the cleaned worldwide hospital dataset into Supabase.
// Idempotent: rows are keyed by source_id (the CSV hospital_id), so running
// this twice updates the same rows instead of creating duplicates. The CSV is
// never modified; rows are validated and imported in batches.
//
// Usage: npm run import:hospitals [-- --file=../worldwide_hospitals_10000-v3.csv]
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createClient } from '@supabase/supabase-js';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(serverDir, '..');

const EXPECTED_COLUMNS = [
  'hospital_id',
  'hospital_name',
  'country',
  'state_province',
  'latitude',
  'longitude',
  'emergency_number',
];
const BATCH_SIZE = 500;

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

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((value) => value !== '')) rows.push(row);
  return rows;
}

function validateRow(raw, seenIds) {
  const reasons = [];
  const hospitalId = raw.hospital_id ?? '';
  const name = raw.hospital_name ?? '';
  const country = raw.country ?? '';
  const state = raw.state_province ?? '';
  const emergency = raw.emergency_number ?? '';

  if (!hospitalId.trim()) reasons.push('missing hospital_id');
  else if (hospitalId.length > 64) reasons.push('hospital_id longer than 64 characters');
  else if (seenIds.has(hospitalId)) reasons.push('duplicate hospital_id in file');

  if (name.trim().length < 2 || name.length > 120) {
    reasons.push('hospital_name must be 2 to 120 characters');
  }
  if (!country.trim()) reasons.push('missing country');
  if (!emergency.trim()) reasons.push('missing emergency_number');

  const latText = String(raw.latitude ?? '').trim();
  const lngText = String(raw.longitude ?? '').trim();
  const lat = Number(latText);
  const lng = Number(lngText);
  if (!latText || !lngText) {
    reasons.push('missing latitude or longitude (geocoding is not performed by this import)');
  } else {
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      reasons.push('latitude is not a valid worldwide coordinate');
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      reasons.push('longitude is not a valid worldwide coordinate');
    }
  }

  if (reasons.length > 0) return { reasons };

  return {
    row: {
      source_id: hospitalId,
      name,
      country,
      state_province: state,
      lat,
      lng,
      emergency_number: emergency,
      phone: null,
      // Imported listings are unclaimed: unverified, with availability unknown.
      accepting: false,
      beds: false,
      oxygen: false,
      blood: false,
      verified: false,
      is_demo: false,
      updated_at: new Date().toISOString(),
    },
  };
}

async function main() {
  const fileArg = process.argv.slice(2).find((arg) => arg.startsWith('--file='));
  const csvPath = resolve(
    fileArg ? fileArg.slice('--file='.length) : join(repoRoot, 'worldwide_hospitals_10000-v3.csv'),
  );
  if (!existsSync(csvPath)) {
    throw new Error(`Dataset file not found: ${csvPath}`);
  }

  const serverEnv = readEnvFile(join(serverDir, '.env'));
  const url = process.env.SUPABASE_URL || serverEnv.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || serverEnv.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in server/.env.');
  }

  const csv = readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const parsed = parseCsv(csv);
  const header = parsed.shift() || [];
  if (
    header.length !== EXPECTED_COLUMNS.length ||
    EXPECTED_COLUMNS.some((column, index) => header[index] !== column)
  ) {
    throw new Error(`Unexpected CSV columns. Expected: ${EXPECTED_COLUMNS.join(', ')}`);
  }

  const rejected = [];
  const valid = [];
  const seenIds = new Set();
  parsed.forEach((values, index) => {
    const line = index + 2;
    if (values.length !== EXPECTED_COLUMNS.length) {
      rejected.push({ line, hospitalId: values[0] || '(blank)', reason: `expected ${EXPECTED_COLUMNS.length} columns, got ${values.length}` });
      return;
    }
    const raw = Object.fromEntries(EXPECTED_COLUMNS.map((column, i) => [column, values[i]]));
    const result = validateRow(raw, seenIds);
    if (result.reasons) {
      rejected.push({ line, hospitalId: raw.hospital_id || '(blank)', reason: result.reasons.join('; ') });
      return;
    }
    seenIds.add(result.row.source_id);
    valid.push(result.row);
  });

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let upserted = 0;
  for (let i = 0; i < valid.length; i += BATCH_SIZE) {
    const batch = valid.slice(i, i + BATCH_SIZE);
    const { error } = await supabase
      .from('hospitals')
      .upsert(batch, { onConflict: 'source_id' });
    if (error) {
      throw new Error(`Batch starting at row ${i + 1} failed: ${error.message}`);
    }
    upserted += batch.length;
  }

  // Verify the final database state for imported rows.
  const { count, error: countError } = await supabase
    .from('hospitals')
    .select('id', { count: 'exact', head: true })
    .not('source_id', 'is', null);
  if (countError) throw countError;

  const reasonCounts = new Map();
  for (const item of rejected) {
    reasonCounts.set(item.reason, (reasonCounts.get(item.reason) || 0) + 1);
  }

  console.log(`Dataset: ${csvPath}`);
  console.log(`Rows read: ${parsed.length}`);
  console.log(`Rows upserted: ${upserted}`);
  console.log(`Rows rejected: ${rejected.length}`);
  console.log(`Imported rows currently in database: ${count}`);
  if (rejected.length > 0) {
    console.log('Rejection reasons:');
    for (const [reason, total] of reasonCounts) {
      console.log(`  - ${reason}: ${total}`);
    }
    console.log('First rejected rows:');
    for (const item of rejected.slice(0, 25)) {
      console.log(`  line ${item.line} (${item.hospitalId}): ${item.reason}`);
    }
  }
}

main().catch((error) => {
  console.error(`Hospital import failed: ${error?.message || 'unknown error'}`);
  process.exit(1);
});
