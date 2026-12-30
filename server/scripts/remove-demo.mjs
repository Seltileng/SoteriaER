// Remove all seeded demo hospitals, demo accounts and demo-only data.
// Idempotent. Uses the server-only service role key from server/.env.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createClient } from '@supabase/supabase-js';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(serverDir, '..');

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

async function main() {
  const serverEnv = readEnvFile(join(serverDir, '.env'));
  const rootEnv = readEnvFile(join(repoRoot, '.env'));
  const url = process.env.SUPABASE_URL || serverEnv.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || serverEnv.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in server/.env.');
  }
  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const emails = [
    rootEnv.DEMO_DOCTOR_EMAIL,
    rootEnv.DEMO_STAFF_EMAIL,
    rootEnv.DEMO_USER_EMAIL,
  ]
    .filter(Boolean)
    .map((email) => email.toLowerCase());

  const { data: demoProfiles, error: profileError } = await supabase
    .from('profiles')
    .select('user_id,email')
    .eq('is_demo', true);
  if (profileError) throw profileError;

  const userIds = new Set((demoProfiles || []).map((row) => row.user_id));
  if (emails.length > 0) {
    for (let page = 1; page <= 20; page += 1) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      const users = data?.users || [];
      for (const user of users) {
        if (emails.includes(String(user.email || '').toLowerCase())) userIds.add(user.id);
      }
      if (users.length < 1000) break;
    }
  }

  let removedUsers = 0;
  for (const userId of userIds) {
    const { error } = await supabase.auth.admin.deleteUser(userId);
    if (!error) removedUsers += 1;
  }

  // Clean any orphan demo rows if an auth user was already deleted.
  for (const table of [
    'alerts',
    'profiles',
    'doctor_profiles',
    'doctor_credentials',
    'doctor_invitations',
    'doctor_availability',
    'consents',
    'appointments',
    'payments',
    'refunds',
    'consultation_notes',
    'patient_profiles',
    'doctor_ratings',
    'reports',
    'notifications',
  ]) {
    await supabase.from(table).delete().eq('is_demo', true);
  }

  const { data: removedHospitals, error: hospitalError } = await supabase
    .from('hospitals')
    .delete()
    .eq('is_demo', true)
    .select('id');
  if (hospitalError) throw hospitalError;

  console.log(
    `Removed ${removedHospitals?.length || 0} demo hospitals and ${removedUsers} demo accounts.`,
  );
}

main().catch((error) => {
  console.error(`Demo removal failed: ${error?.message || 'unknown error'}`);
  process.exit(1);
});
