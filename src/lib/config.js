const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

export const API_URL = rawApiUrl;
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

/** Local emergency number. Change here and every call button follows. */
export const EMERGENCY_NUMBER = '112';
export const EMERGENCY_HREF = `tel:${EMERGENCY_NUMBER}`;

export const REFRESH_INTERVAL_MS = 15_000;
export const STALE_AFTER_MINUTES = 30;
