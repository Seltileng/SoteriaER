import { createClient } from '@supabase/supabase-js';
import { DEMO_MODE, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

export const SUPABASE_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase =
  !DEMO_MODE && SUPABASE_CONFIGURED
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          // Session survives page reloads (localStorage) and refreshes itself.
          persistSession: true,
          autoRefreshToken: true,
          // Email confirmation / password-reset links land back in the app
          // with tokens in the URL; Supabase exchanges them for a session.
          detectSessionInUrl: true,
        },
      })
    : null;

/** Absolute URL Supabase should send the browser back to after an email link. */
export function authRedirectUrl(path = '/auth/callback') {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}

const AUTH_REDIRECT_KEY = 'soteriaer_auth_redirect_v1';
const AUTH_PAGES = ['/login', '/signup', '/check-email', '/forgot-password', '/reset-password', '/auth/callback'];

/** Only allow internal paths (never external URLs or other auth pages). */
export function safeInternalRedirect(from, fallback = '/profile') {
  if (
    typeof from === 'string' &&
    from.startsWith('/') &&
    !from.startsWith('//') &&
    !AUTH_PAGES.some((page) => from === page || from.startsWith(`${page}?`) || from.startsWith(`${page}#`))
  ) {
    return from;
  }
  return fallback;
}

/**
 * Remember where the user was headed before the auth round-trip (login,
 * sign-up, email confirmation, password reset use sessionStorage so the
 * intent survives leaving for the inbox and coming back).
 */
export function rememberAuthRedirect(path) {
  if (typeof window === 'undefined') return;
  const safe = safeInternalRedirect(path, null);
  if (safe) {
    try {
      window.sessionStorage.setItem(AUTH_REDIRECT_KEY, safe);
    } catch {
      // Storage unavailable — callers still pass state/query fallbacks.
    }
  }
}

export function consumeAuthRedirect(fallback = '/profile') {
  if (typeof window === 'undefined') return fallback;
  let stored = null;
  try {
    stored = window.sessionStorage.getItem(AUTH_REDIRECT_KEY);
    window.sessionStorage.removeItem(AUTH_REDIRECT_KEY);
  } catch {
    stored = null;
  }
  return safeInternalRedirect(stored, fallback);
}

export function peekAuthRedirect() {
  if (typeof window === 'undefined') return null;
  try {
    return safeInternalRedirect(window.sessionStorage.getItem(AUTH_REDIRECT_KEY), null);
  } catch {
    return null;
  }
}
