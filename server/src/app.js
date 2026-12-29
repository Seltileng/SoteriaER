import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';

import { createRequireAuth, requireRole } from './auth.js';
import { loadEncryptionKey } from './crypto.js';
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
} = {}) {
  if (!repository) throw new Error('createApp requires a repository.');
  if (!verifyToken) throw new Error('createApp requires verifyToken.');

  const app = express();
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
  const requireStaff = [requireAuth, requireRole('staff', 'hospital')];
  const requireAdmin = [requireAuth, requireRole('admin')];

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
    asyncHandler(async (req, res) => {
      const origin = parseCoordinateQuery(req.query);
      const rows = await repository.listVerifiedHospitals();
      const hospitals = rows
        .filter((row) => row.verified)
        .map((row) => serializeHospital(row, origin));
      res.json(sortPublicHospitals(hospitals));
    }),
  );

  const alertLimiter = rateLimit({
    windowMs: alertRateLimit.windowMs ?? 10 * 60 * 1000,
    max: alertRateLimit.max ?? 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many alerts. Please call the hospital or 112.' },
  });

  app.post(
    '/api/alerts',
    alertLimiter,
    asyncHandler(async (req, res) => {
      const { hospitalId, note } = validateAlert(req.body);
      const hospital = await repository.getHospitalById(hospitalId);
      // Unverified hospitals are not public, so alerts to them look like 404.
      if (!hospital || !hospital.verified) {
        throw new HttpError(404, 'That hospital is no longer listed.');
      }
      const alert = await repository.createAlert({
        hospital_id: hospital.id,
        note,
      });
      res.status(201).json(serializeAlert(alert));
    }),
  );

  // ---- Staff (own hospital only, derived from the profile) ---------------

  function staffHospitalId(req) {
    const id = req.profile?.hospital_id;
    if (!id) throw new HttpError(404, 'No hospital is linked to this staff account.');
    return id;
  }

  app.get(
    '/api/staff/hospital',
    ...requireStaff,
    asyncHandler(async (req, res) => {
      const hospital = await repository.getHospitalById(staffHospitalId(req));
      if (!hospital) throw new HttpError(404, 'No hospital is linked to this staff account.');
      res.json(serializeHospital(hospital));
    }),
  );

  app.patch(
    '/api/staff/hospital',
    ...requireStaff,
    asyncHandler(async (req, res) => {
      const patch = validateStaffPatch(req.body);
      const updated = await repository.updateHospital(staffHospitalId(req), patch);
      if (!updated) throw new HttpError(404, 'No hospital is linked to this staff account.');
      res.json(serializeHospital(updated));
    }),
  );

  app.get(
    '/api/staff/alerts',
    ...requireStaff,
    asyncHandler(async (req, res) => {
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
      res.json(rows.map((row) => serializeHospital(row)));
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
