import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

import { createApp } from './createApp.js';
import { createSupabaseRepository } from './supabaseRepo.js';

// Load server/.env regardless of the directory the process was started from.
// On Vercel the file is absent and environment variables are injected by the
// platform, so dotenv simply leaves existing process env values untouched.
dotenv.config({
  path: join(fileURLToPath(new URL('.', import.meta.url)), '..', '.env'),
});

/**
 * Build the configured Express app. Shared by the local HTTP server
 * (src/index.js) and the Vercel serverless entrypoint (api/index.js).
 */
export function createServerApp({ env = process.env, app } = {}) {
  const url = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !serviceRoleKey) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy server/.env.example to server/.env and fill it in, or set them in your host environment.',
    );
  }

  // Service-role client: server only, bypasses RLS. Never send this key
  // to the browser and never prefix it with VITE_.
  const supabase = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const repository = createSupabaseRepository(supabase);

  async function verifyToken(token) {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      // Network/upstream failure (no HTTP status) -> 503, bad token -> 401.
      if (!error?.status || error.status >= 500) {
        const err = new Error('Could not verify your session. Please try again shortly.');
        err.status = 503;
        throw err;
      }
      throw new Error('Invalid token.');
    }
    return data.user;
  }

  const alertMax = Number(env.ALERT_RATE_LIMIT_MAX);
  const alertWindowMinutes = Number(env.ALERT_RATE_LIMIT_WINDOW_MINUTES);

  return createApp({
    repository,
    verifyToken,
    frontendOrigin: env.FRONTEND_ORIGIN || 'http://localhost:5173',
    // Vercel terminates TLS and forwards requests through its proxy.
    trustProxy: env.TRUST_PROXY === 'true' || Boolean(env.VERCEL),
    alertRateLimit: {
      ...(Number.isFinite(alertMax) && alertMax > 0 ? { max: alertMax } : {}),
      ...(Number.isFinite(alertWindowMinutes) && alertWindowMinutes > 0
        ? { windowMs: alertWindowMinutes * 60 * 1000 }
        : {}),
    },
    encryptionKey: env.SOTERIA_ENCRYPTION_KEY,
    paystackSecretKey: env.PAYSTACK_SECRET_KEY,
    paymentCallbackUrl: env.PAYSTACK_CALLBACK_URL,
    ngnPerUsd: Number(env.NGN_PER_USD) || 1600,
    app,
  });
}
