import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';

import { createOptionalAuth, createRequireAuth, requireRole } from './auth.js';
import { loadEncryptionKey } from './crypto.js';
import { createPhotonGeocoder } from './geocode.js';
import { createPaystackProvider } from './payments.js';
import { registerPlatformRoutes } from './platformRoutes.js';
import {
  HttpError,
  asyncHandler,
  serializeAlert,
  serializeHospital,
  sortPublicHospitals,
} from './lib.js';
import {
  parseCoordinateQuery,
  parseNearbyQuery,
  validateAlert,
  validateCreateHospital,
  validateHospitalId,
  validateStaffPatch,
  validateUpdateHospital,
} from './validate.js';

/**
 * @param {object} deps
 * @param {object} deps.repository      see supabaseRepo.js (or a test double)
 * @param {Function} deps.verifyToken   token -> Supabase user
 * @param {string|string[]} [deps.frontendOrigin] allowed CORS origin(s)
 * @param {{windowMs?:number, max?:number}} [deps.alertRateLimit]
 * @param {boolean} [deps.trustProxy]
 */
export function createApp({
  repository,
  verifyToken,
  frontendOrigin = 'http://localhost:5173',
  alertRateLimit = {},
  trustProxy = false,
  encryptionKey = process.env.SOTERIA_ENCRYPTION_KEY,
  paymentProvider = null,
  paystackSecretKey = process.env.PAYSTACK_SECRET_KEY,
  paymentCallbackUrl = '',
  ngnPerUsd = Number(process.env.NGN_PER_USD) || 1600,
  geocoder = null,
  app = express(),
} = {}) {
  if (!repository) throw new Error('createApp requires a repository.');
  if (!verifyToken) throw new Error('createApp requires verifyToken.');
  if (trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const origins = (Array.isArray(frontendOrigin)
    ? frontendOrigin
    : String(frontendOrigin).split(','))
    .map((value) => value.trim())
    .filter(Boolean);

  app.use(helmet({ crossOriginResourcePolicy: false }));
  // Only the frontend origin(s) may call the API from a browser.
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || origins.includes(origin)) return callback(null, true);
        return callback(new HttpError(403, 'Origin not allowed.'));
      },
    }),
  );
  const verifyJson = (req, res, buf) => {
    req.rawBody = buf;
  };
  const smallJson = express.json({ limit: '16kb', verify: verifyJson });
  const largeJson = express.json({ limit: '7mb', verify: verifyJson });
  app.use((req, res, next) => {
    if (req.path === '/api/doctor/credentials') return largeJson(req, res, next);
    return smallJson(req, res, next);
  });

  const requireAuth = createRequireAuth({ repository, verifyToken });
  const optionalAuth = createOptionalAuth({ repository, verifyToken });
  const requireStaff = [requireAuth, requireRole('staff', 'hospital')];
  const requireAdmin = [requireAuth, requireRole('admin')];

  function wantsDemoMode(req) {
    const value = String(req.query?.demo ?? '').trim().toLowerCase();
    return ['1', 'true', 'yes'].includes(value);
  }

  function isDemoRow(row) {
    return Boolean(row?.is_demo ?? row?.isDemo);
  }

  async function logAdminAction(req, action, entityType, entityId, details = {}) {
    if (typeof repository.createAuditLog !== 'function') return;
    try {
      await repository.createAuditLog({
        actor_user_id: req.profile?.user_id,
        actor_email: req.user?.email || req.profile?.email || '',
        action,
        entity_type: entityType,
        entity_id: entityId == null ? null : String(entityId),
        details,
        created_at: new Date().toISOString(),
      });
    } catch {
      console.error(`Audit log write failed for ${action}`);
    }
  }

  app.get('/health', (req, res) => res.json({ ok: true }));

  // ---- Public ------------------------------------------------------------

  app.get(
    '/api/hospitals',
    optionalAuth,
    asyncHandler(async (req, res) => {
      const origin = parseCoordinateQuery(req.query);
      // Demo accounts always see demo-only results. Explicit test mode shows
      // demo-only results to anyone; real and demo rows are never mixed.
      const demoMode = Boolean(req.profile?.is_demo) || wantsDemoMode(req);
      const rows = await repository.listVerifiedHospitals();
      const hospitals = rows
        .filter((row) => row.verified && isDemoRow(row) === demoMode)
        .map((row) => serializeHospital(row, origin));
      res.json(sortPublicHospitals(hospitals));
    }),
  );

  app.get(
    '/api/hospitals/nearby',
    optionalAuth,
    asyncHandler(async (req, res) => {
      const params = parseNearbyQuery(req.query);
      const demoMode = Boolean(req.profile?.is_demo) || wantsDemoMode(req);
      const result = await repository.listNearbyHospitals({
        ...params,
        demo: demoMode,
      });
      const hospitals = result.rows.map((row) => serializeHospital(row, params.origin));
      res.json({
        hospitals,
        page: params.page,
        pageSize: params.pageSize,
        total: result.total,
        hasMore: params.page * params.pageSize < result.total,
      });
    }),
  );

  const alertLimiter = rateLimit({
    windowMs: alertRateLimit.windowMs ?? 10 * 60 * 1000,
    max: alertRateLimit.max ?? 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many alerts. Please call the hospital or your local emergency number.' },
  });

  app.post(
    '/api/alerts',
    optionalAuth,
    alertLimiter,
    asyncHandler(async (req, res) => {
      const { hospitalId, note } = validateAlert(req.body);
      const hospital = await repository.getHospitalById(hospitalId);
      const demoMode = Boolean(req.profile?.is_demo) || wantsDemoMode(req);
      // Unverified hospitals are not public, and demo/real rows never mix.
      if (!hospital || !hospital.verified || isDemoRow(hospital) !== demoMode) {
        throw new HttpError(404, 'That hospital is no longer listed.');
      }
      const alert = await repository.createAlert({
        hospital_id: hospital.id,
        note,
        is_demo: isDemoRow(hospital),
      });
      res.status(201).json(serializeAlert(alert));
    }),
  );

  // ---- Geocoder proxy (Photon / OpenStreetMap) ----------------------------
  const resolvedGeocoder = geocoder || createPhotonGeocoder();
  const geocodeLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many location searches. Please wait a moment and try again.' },
  });
  const geocodeAttribution = {
    text: 'Search by Photon · © OpenStreetMap contributors',
    photonUrl: 'https://photon.komoot.io/',
    osmUrl: 'https://www.openstreetmap.org/copyright',
  };

  app.get(
    '/api/geocode/search',
    geocodeLimiter,
    asyncHandler(async (req, res) => {
      const q = String(req.query?.q ?? '').trim();
      if (q.length < 2) throw new HttpError(400, 'Enter at least 2 characters to search.');
      if (q.length > 120) throw new HttpError(400, 'Search text is too long.');
      const results = await resolvedGeocoder.search(q, {
        limit: 5,
        lang: String(req.query?.lang || 'en'),
      });
      res.json({ results, attribution: geocodeAttribution });
    }),
  );

  app.get(
    '/api/geocode/reverse',
    geocodeLimiter,
    asyncHandler(async (req, res) => {
      const origin = parseCoordinateQuery(req.query);
      if (!origin) throw new HttpError(400, 'Both lat and lng are required.');
      const place = await resolvedGeocoder.reverse(origin.lat, origin.lng, {
        lang: String(req.query?.lang || 'en'),
      });
      res.json({ place, attribution: geocodeAttribution });
    }),
  );

  // ---- Staff (own hospital only, derived from the profile) ---------------

  function staffHospitalId(req) {
    const id = req.profile?.hospital_id;
    if (!id) throw new HttpError(404, 'No hospital is linked to this staff account.');
    return id;
  }

  async function requireStaffHospital(req) {
    const hospital = await repository.getHospitalById(staffHospitalId(req));
    if (!hospital) throw new HttpError(404, 'No hospital is linked to this staff account.');
    if (isDemoRow(hospital) !== Boolean(req.profile.is_demo)) {
      throw new HttpError(403, 'This account cannot access that hospital.');
    }
    return hospital;
  }

  app.get(
    '/api/staff/hospital',
    ...requireStaff,
    asyncHandler(async (req, res) => {
      const hospital = await requireStaffHospital(req);
      res.json(serializeHospital(hospital));
    }),
  );

  app.patch(
    '/api/staff/hospital',
    ...requireStaff,
    asyncHandler(async (req, res) => {
      const patch = validateStaffPatch(req.body);
      await requireStaffHospital(req);
      const updated = await repository.updateHospital(staffHospitalId(req), patch);
      if (!updated) throw new HttpError(404, 'No hospital is linked to this staff account.');
      res.json(serializeHospital(updated));
    }),
  );

  app.get(
    '/api/staff/alerts',
    ...requireStaff,
    asyncHandler(async (req, res) => {
      await requireStaffHospital(req);
      const rows = await repository.listAlertsForHospital(staffHospitalId(req));
      res.json(rows.map(serializeAlert));
    }),
  );

  // ---- Admin -------------------------------------------------------------

  app.get(
    '/api/admin/hospitals',
    ...requireAdmin,
    asyncHandler(async (req, res) => {
      const rows = await repository.listAllHospitals();
      // Demo rows are managed by the seed/remove scripts and never mixed into
      // the real admin hospital list.
      res.json(rows.filter((row) => !isDemoRow(row)).map((row) => serializeHospital(row)));
    }),
  );

  app.post(
    '/api/admin/hospitals',
    ...requireAdmin,
    asyncHandler(async (req, res) => {
      const payload = validateCreateHospital(req.body);
      const created = await repository.createHospital(payload);
      await logAdminAction(req, 'hospital.created', 'hospital', created.id, { name: created.name, verified: Boolean(created.verified) });
      res.status(201).json(serializeHospital(created));
    }),
  );

  app.patch(
    '/api/admin/hospitals/:id',
    ...requireAdmin,
    asyncHandler(async (req, res) => {
      const id = validateHospitalId(req.params.id);
      const patch = validateUpdateHospital(req.body);
      const updated = await repository.updateHospital(id, patch);
      if (!updated) throw new HttpError(404, 'That hospital could not be found.');
      await logAdminAction(req, patch.verified === true ? 'hospital.verified' : patch.verified === false ? 'hospital.unverified' : 'hospital.updated', 'hospital', id, patch);
      res.json(serializeHospital(updated));
    }),
  );

  app.delete(
    '/api/admin/hospitals/:id',
    ...requireAdmin,
    asyncHandler(async (req, res) => {
      const id = validateHospitalId(req.params.id);
      const existing = await repository.getHospitalById(id);
      const deleted = await repository.deleteHospital(id);
      if (!deleted) throw new HttpError(404, 'That hospital could not be found.');
      await logAdminAction(req, 'hospital.deleted', 'hospital', id, { name: existing?.name || '' });
      res.status(204).end();
    }),
  );

  const resolvedKey = Buffer.isBuffer(encryptionKey)
    ? encryptionKey
    : loadEncryptionKey(encryptionKey);
  const resolvedProvider =
    paymentProvider ||
    (paystackSecretKey
      ? createPaystackProvider({
          secretKey: paystackSecretKey,
          callbackUrl: paymentCallbackUrl || `${origins[0] || 'http://localhost:5173'}/patient`,
        })
      : null);

  registerPlatformRoutes(app, {
    repository,
    requireAuth,
    optionalAuth,
    requireRole,
    encryptionKey: resolvedKey,
    paymentProvider: resolvedProvider,
    ngnPerUsd,
    frontendOrigin: origins[0] || 'http://localhost:5173',
  });

  // ---- Fallbacks -----------------------------------------------------------

  app.use((req, res) => res.status(404).json({ error: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ error: 'Request body must be valid JSON.' });
    }
    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error(err);
    const message =
      status >= 500 ? 'The hospital service is having trouble. Please try again shortly.' : err.message;
    return res.status(status).json({ error: message });
  });

  return app;
}
