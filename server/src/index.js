import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

import { createApp } from './app.js';
import { createSupabaseRepository } from './supabaseRepo.js';

dotenv.config();

const url = process.env.SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!url || !serviceRoleKey) {
  console.error(
    'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy server/.env.example to server/.env and fill it in.',
  );
  process.exit(1);
}

// Service-role client: server only, bypasses RLS. Never send this key
// to the browser and never prefix it with VITE_.
const supabase = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const repository = createSupabaseRepository(supabase);

async function verifyToken(token) {
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) throw new Error('Invalid token.');
  return data.user;
}

const alertMax = Number(process.env.ALERT_RATE_LIMIT_MAX);
const alertWindowMinutes = Number(process.env.ALERT_RATE_LIMIT_WINDOW_MINUTES);

const app = createApp({
  repository,
  verifyToken,
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
  trustProxy: process.env.TRUST_PROXY === 'true',
  alertRateLimit: {
    ...(Number.isFinite(alertMax) && alertMax > 0 ? { max: alertMax } : {}),
    ...(Number.isFinite(alertWindowMinutes) && alertWindowMinutes > 0
      ? { windowMs: alertWindowMinutes * 60 * 1000 }
      : {}),
  },
});

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`SoteriaER API listening on http://localhost:${port}`);
});
