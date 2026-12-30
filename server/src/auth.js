// Supabase token verification + profile/role loading.
// verifyToken(token) must resolve to the Supabase Auth user (or { user })
// and throw/reject for invalid tokens. In production index.js wires it
// to supabase.auth.getUser(token); tests inject a stub.

import { HttpError, asyncHandler } from './lib.js';

/** `Authorization: Bearer <supabase access token>` -> req.user, req.profile */
export function createRequireAuth({ repository, verifyToken }) {
  return asyncHandler(async (req, res, next) => {
    const header = req.get('authorization') || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new HttpError(401, 'Sign in required.');
    }

    let user;
    try {
      const result = await verifyToken(token.trim());
      user = result?.user ?? result;
    } catch (err) {
      // Upstream/network failures are not the caller's fault: surface as 503.
      if (err?.status) throw err;
      throw new HttpError(401, 'Your session is invalid or has expired.');
    }
    if (!user?.id) throw new HttpError(401, 'Your session is invalid or has expired.');

    const profile = await repository.getProfile(user.id);
    if (!profile) {
      throw new HttpError(403, 'This account has not been granted staff or admin access.');
    }
    req.user = user;
    req.profile = profile;
    next();
  });
}

/**
 * Like createRequireAuth, but public endpoints use it to detect a demo-account
 * session when an Authorization header is present. No header = anonymous.
 */
export function createOptionalAuth({ repository, verifyToken }) {
  return asyncHandler(async (req, res, next) => {
    const header = req.get('authorization') || '';
    if (!header) return next();
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) return next();
    try {
      const result = await verifyToken(token.trim());
      const user = result?.user ?? result;
      if (user?.id) {
        req.user = user;
        req.profile = await repository.getProfile(user.id);
      }
    } catch {
      // Public endpoints ignore unreadable tokens; protected routes still reject.
    }
    return next();
  });
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.profile?.role)) {
      return next(new HttpError(403, "You don't have permission to do that."));
    }
    return next();
  };
}
