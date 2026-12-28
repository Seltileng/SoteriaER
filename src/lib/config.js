const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

export const API_URL = rawApiUrl;
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

/**
 * Without an API URL, the app runs against a local, clearly-labelled sample
 * backend. If VITE_API_URL is set we never fall back to sample hospitals:
 * live data and demo data must never be mixed in an emergency tool.
 */
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true' || !API_URL;

/** Local emergency number. Change here and every call button follows. */
export const EMERGENCY_NUMBER = '112';
export const EMERGENCY_HREF = `tel:${EMERGENCY_NUMBER}`;

export const REFRESH_INTERVAL_MS = 15_000;
export const STALE_AFTER_MINUTES = 90;
