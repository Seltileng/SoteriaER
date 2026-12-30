import { randomUUID } from 'node:crypto';

import { createCipher } from './crypto.js';
import { HttpError, asyncHandler } from './lib.js';
import {
  MAX_DONATION_CAUSES,
  validateAppointmentCreate,
  validateAvailability,
  validateCancel,
  validateCause,
  validateCauseUpdate,
  validateConsent,
  validateCredentialUpload,
  validateDoctorProfile,
  validateDoctorStatus,
  validateHospitalOnboard,
  validateId,
  validateInvite,
  validateInviteAccept,
  validateNote,
  validatePatientProfile,
  validatePaymentInitialize,
  validatePaymentVerify,
  validateRating,
  validateReport,
  validateReportUpdate,
  validateReschedule,
} from './platformValidate.js';

export const SHARES = {
  doctor: 0.95,
  platform: 0.04, // 2% base + the remaining 2% goes to Soteria
  hospital: 0.01,
  donation: 0.02,
};

function nowIso() {
  return new Date().toISOString();
}

function roundShare(amount, rate) {
  return Math.round(amount * rate);
}

function serializeHospitalEssentials(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    name: row.name || '',
    phone: row.phone || '',
    lat: Number(row.lat),
    lng: Number(row.lng),
    accepting: Boolean(row.accepting),
    beds: Boolean(row.beds),
    oxygen: Boolean(row.oxygen),
    blood: Boolean(row.blood),
    verified: Boolean(row.verified),
    isDemo: Boolean(row.is_demo ?? row.isDemo),
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

function isDemoRow(row) {
  return Boolean(row?.is_demo ?? row?.isDemo);
}

function serializeCredential(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    fileName: row.file_name ?? row.fileName ?? '',
    sizeBytes: row.size_bytes ?? row.sizeBytes ?? 0,
    sha256: row.sha256 || '',
    uploadedAt: row.uploaded_at ?? row.uploadedAt ?? null,
  };
}

function serializeDoctorPrivate(row, profile) {
  return {
    id: String(row?.user_id ?? profile?.user_id ?? ''),
    fullName: row?.full_name || profile?.full_name || '',
    email: row?.email || profile?.email || '',
    phone: row?.phone || profile?.phone || '',
    specialty: row?.specialty || '',
    bio: row?.bio || '',
    hospitalId: row?.hospital_id ?? profile?.hospital_id ?? null,
    status: row?.status || 'pending',
    rejectionReason: row?.rejection_reason || '',
    consultationFeeNgn: row?.consultation_fee_ngn ? row.consultation_fee_ngn / 100 : 0,
    consultationFeeNgnMinor: row?.consultation_fee_ngn || 0,
    isDemo: isDemoRow(row) || isDemoRow(profile),
    credential: serializeCredential(row?.credential || null),
    createdAt: row?.created_at ?? row?.createdAt ?? null,
    updatedAt: row?.updated_at ?? row?.updatedAt ?? null,
  };
}

function serializeDoctorPublic(row, hospital, rating, ngnPerUsd) {
  const feeMinor = row.consultation_fee_ngn || 0;
  const usdMinor = Math.max(1, Math.round(feeMinor / ngnPerUsd));
  const showRating = (rating?.count || 0) >= 50;
  return {
    id: String(row.user_id),
    fullName: row.full_name || '',
    specialty: row.specialty || '',
    bio: row.bio || '',
    hospitalId: row.hospital_id || null,
    hospitalName: hospital?.name || null,
    consultationFeeNgn: feeMinor / 100,
    consultationFeeNgnMinor: feeMinor,
    consultationFeeUsd: usdMinor / 100,
    consultationFeeUsdMinor: usdMinor,
    ratingCount: rating?.count || 0,
    averageRating: showRating ? Math.round(rating.average * 100) / 100 : null,
    isDemo: isDemoRow(row) || isDemoRow(hospital),
  };
}

function serializeAvailability(row, booked = false) {
  return {
    id: String(row.id),
    doctorId: String(row.doctor_id ?? row.doctorId),
    startsAt: row.starts_at ?? row.startsAt,
    endsAt: row.ends_at ?? row.endsAt,
    booked: Boolean(booked),
    isDemo: isDemoRow(row),
  };
}

function serializeAppointment(row, extras = {}) {
  return {
    id: String(row.id),
    patientId: String(row.patient_id ?? row.patientId),
    doctorId: String(row.doctor_id ?? row.doctorId),
    doctorName: extras.doctorName || '',
    patientName: extras.patientName || '',
    patientEmail: extras.patientEmail || '',
    doctorEmail: extras.doctorEmail || '',
    hospitalId: row.hospital_id ?? row.hospitalId ?? null,
    availabilityId: row.availability_id ?? row.availabilityId ?? null,
    startsAt: row.starts_at ?? row.startsAt,
    endsAt: row.ends_at ?? row.endsAt,
    status: row.status,
    isEmergency: Boolean(row.is_emergency ?? row.isEmergency),
    isDemo: isDemoRow(row),
    currency: row.currency || 'NGN',
    feeMinor: row.fee_minor ?? row.feeMinor ?? 0,
    donationMinor: row.donation_minor ?? row.donationMinor ?? 0,
    totalMinor: row.total_minor ?? row.totalMinor ?? 0,
    doctorShareMinor: row.doctor_share_minor ?? row.doctorShareMinor ?? 0,
    platformShareMinor: row.platform_share_minor ?? row.platformShareMinor ?? 0,
    hospitalShareMinor: row.hospital_share_minor ?? row.hospitalShareMinor ?? 0,
    donationCauseId: row.donation_cause_id ?? row.donationCauseId ?? null,
    donationCauseName: extras.causeName || null,
    videoLink: row.video_link ?? row.videoLink ?? null,
    paymentStatus: row.payment_status ?? row.paymentStatus ?? 'not_required',
    paymentReference: row.payment_reference ?? row.paymentReference ?? null,
    receiptNumber: row.payment_status === 'paid' || row.payment_status === 'refunded'
      ? `SR-${String(row.id).slice(0, 8).toUpperCase()}`
      : null,
    reminderSentAt: row.reminder_sent_at ?? row.reminderSentAt ?? null,
    cancelledAt: row.cancelled_at ?? row.cancelledAt ?? null,
    cancellationReason: row.cancellation_reason ?? row.cancellationReason ?? '',
    completedAt: row.completed_at ?? row.completedAt ?? null,
    createdAt: row.created_at ?? row.createdAt ?? null,
  };
}

function serializeCause(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    name: row.name || '',
    description: row.description || '',
    active: Boolean(row.active ?? true),
    createdAt: row.created_at ?? row.createdAt ?? null,
  };
}

function serializeReport(row, extras = {}) {
  return {
    id: String(row.id),
    reporterId: String(row.reporter_id ?? row.reporterId),
    reporterName: extras.reporterName || '',
    reporterEmail: extras.reporterEmail || '',
    reporterRole: extras.reporterRole || '',
    appointmentId: row.appointment_id ?? row.appointmentId ?? null,
    category: row.category,
    description: row.description,
    status: row.status,
    resolutionNote: row.resolution_note ?? row.resolutionNote ?? '',
    isDemo: isDemoRow(row),
    createdAt: row.created_at ?? row.createdAt ?? null,
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

function serializeNote(row, cipher) {
  if (!row) return null;
  let notes = '';
  if (row.notes_encrypted) {
    try {
      notes = cipher ? cipher.decryptText(row.notes_encrypted) : '';
    } catch {
      notes = '';
    }
  }
  return {
    appointmentId: String(row.appointment_id ?? row.appointmentId),
    notes,
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

function videoLinkFor(appointmentId) {
  return `https://meet.jit.si/SoteriaER-${String(appointmentId).replace(/[^a-zA-Z0-9-]/g, '')}`;
}

/**
 * Registers all account, hospital, doctor, booking, payment, rating,
 * reporting, donation cause and audit-log endpoints.
 */
export function registerPlatformRoutes(
  app,
  {
    repository,
    requireAuth,
    optionalAuth = null,
    requireRole,
    encryptionKey,
    paymentProvider,
    ngnPerUsd = Number(process.env.NGN_PER_USD) || 1600,
    frontendOrigin: _frontendOrigin = 'http://localhost:5173',
  },
) {
  function wantsDemoQuery(req) {
    const value = String(req.query?.demo ?? '').trim().toLowerCase();
    return ['1', 'true', 'yes'].includes(value);
  }
  const cipher = (() => {
    try {
      return createCipher(encryptionKey);
    } catch {
      return null;
    }
  })();

  function requireCipher() {
    if (!cipher) {
      throw new HttpError(503, 'Data encryption is not configured on the server.');
    }
    return cipher;
  }

  function requirePayments() {
    if (!paymentProvider) {
      throw new HttpError(503, 'Payments are not configured on the server.');
    }
    return paymentProvider;
  }

  const requireUser = [requireAuth, requireRole('user')];
  const requireDoctor = [requireAuth, requireRole('doctor')];
  const requireHospital = [requireAuth, requireRole('hospital', 'staff')];
  const requireAdmin = [requireAuth, requireRole('admin')];
  const maybeAuth = optionalAuth || ((req, res, next) => next());

  async function recordAudit(req, action, entityType, entityId, details = {}) {
    if (typeof repository.createAuditLog !== 'function') return;
    try {
      await repository.createAuditLog({
        actor_user_id: req.profile.user_id,
        actor_email: req.user?.email || req.profile?.email || '',
        action,
        entity_type: entityType,
        entity_id: entityId == null ? null : String(entityId),
        details,
        created_at: nowIso(),
      });
    } catch {
      // Audit logging must not break the main admin action; it is also
      // logged server-side if persistence fails.
      console.error(`Audit log write failed for ${action}`);
    }
  }

  async function notify(userIds, appointmentId, type, title, body, scheduledFor = null, isDemo = false) {
    if (typeof repository.createNotifications !== 'function') return;
    const rows = [...new Set(userIds.filter(Boolean))].map((userId) => ({
      user_id: userId,
      appointment_id: appointmentId || null,
      type,
      title,
      body,
      is_demo: Boolean(isDemo),
      scheduled_for: scheduledFor || nowIso(),
      status: scheduledFor && new Date(scheduledFor).getTime() > Date.now() ? 'scheduled' : 'sent',
      created_at: nowIso(),
    }));
    if (rows.length === 0) return;
    try {
      await repository.createNotifications(rows);
    } catch {
      // Notification persistence should not roll back a booking/payment.
    }
  }

  async function scheduleConfirmedNotifications(appointment, doctorName, patientName) {
    const startMs = new Date(appointment.starts_at ?? appointment.startsAt).getTime();
    const demo = isDemoRow(appointment);
    await notify(
      [appointment.patient_id ?? appointment.patientId],
      appointment.id,
      'confirmation',
      demo ? 'Demo consultation confirmed' : 'Consultation confirmed',
      demo
        ? `This is a demo booking with Dr ${doctorName || 'your demo doctor'} for ${new Date(startMs).toLocaleString()}. No real clinician is contacted.`
        : `Your virtual consultation with Dr ${doctorName || 'your doctor'} is confirmed for ${new Date(startMs).toLocaleString()}.`,
      null,
      demo,
    );
    await notify(
      [appointment.doctor_id ?? appointment.doctorId],
      appointment.id,
      'confirmation',
      demo ? 'New demo consultation' : 'New confirmed consultation',
      demo
        ? `${patientName || 'A demo patient'} booked a demo consultation for ${new Date(startMs).toLocaleString()}.`
        : `${patientName || 'A patient'} booked a virtual consultation for ${new Date(startMs).toLocaleString()}.`,
      null,
      demo,
    );
    for (const [offsetHours, label] of [
      [24, '24 hours'],
      [1, '1 hour'],
    ]) {
      const when = startMs - offsetHours * 60 * 60_000;
      if (when > Date.now()) {
        await notify(
          [appointment.patient_id ?? appointment.patientId],
          appointment.id,
          'reminder',
          `Reminder: consultation in ${label}`,
          demo
            ? `Your demo consultation with Dr ${doctorName || 'your demo doctor'} starts at ${new Date(startMs).toLocaleString()}.`
            : `Your virtual consultation with Dr ${doctorName || 'your doctor'} starts at ${new Date(startMs).toLocaleString()}.`,
          new Date(when).toISOString(),
          demo,
        );
        await notify(
          [appointment.doctor_id ?? appointment.doctorId],
          appointment.id,
          'reminder',
          `Reminder: consultation in ${label}`,
          demo
            ? `Demo consultation with ${patientName || 'a demo patient'} starts at ${new Date(startMs).toLocaleString()}.`
            : `Consultation with ${patientName || 'a patient'} starts at ${new Date(startMs).toLocaleString()}.`,
          new Date(when).toISOString(),
          demo,
        );
      }
    }
    return true;
  }

  async function enrichAppointments(rows, { includeEmails = false } = {}) {
    const doctorCache = new Map();
    const patientCache = new Map();
    const causeCache = new Map();
    const result = [];
    for (const row of rows) {
      const doctorId = row.doctor_id ?? row.doctorId;
      const patientId = row.patient_id ?? row.patientId;
      if (!doctorCache.has(doctorId)) {
        doctorCache.set(doctorId, await repository.getDoctorProfile(doctorId));
      }
      if (!patientCache.has(patientId)) {
        patientCache.set(patientId, await repository.getProfile(patientId));
      }
      const causeId = row.donation_cause_id ?? row.donationCauseId;
      if (causeId && !causeCache.has(causeId)) {
        causeCache.set(causeId, await repository.getCauseById(causeId));
      }
      const doctor = doctorCache.get(doctorId);
      const patient = patientCache.get(patientId);
      const cause = causeId ? causeCache.get(causeId) : null;
      const serialized = serializeAppointment(row, {
        doctorName: doctor?.full_name || '',
        patientName: patient?.full_name || '',
        causeName: cause?.name || null,
      });
      if (includeEmails) {
        serialized.doctorEmail = doctor?.email || '';
        serialized.patientEmail = patient?.email || '';
      }
      result.push(serialized);
    }
    return result;
  }

  async function getOwnedAppointment(id, profileOrUserId) {
    const profile =
      typeof profileOrUserId === 'object' && profileOrUserId
        ? profileOrUserId
        : { user_id: profileOrUserId, is_demo: false };
    const appointment = await repository.getAppointmentById(id);
    if (!appointment) throw new HttpError(404, 'Appointment not found.');
    if (isDemoRow(appointment) !== Boolean(profile.is_demo)) {
      throw new HttpError(404, 'Appointment not found.');
    }
    const patientId = appointment.patient_id ?? appointment.patientId;
    const doctorId = appointment.doctor_id ?? appointment.doctorId;
    if (profile.user_id !== patientId && profile.user_id !== doctorId) {
      throw new HttpError(403, "You don't have access to that appointment.");
    }
    return appointment;
  }

  async function assertDoctorBookable(doctor, viewerIsDemo = false) {
    if (!doctor || doctor.status !== 'approved') {
      throw new HttpError(404, 'That doctor is not available for booking.');
    }
    if (isDemoRow(doctor) !== Boolean(viewerIsDemo)) {
      throw new HttpError(404, 'That doctor is not available for booking.');
    }
    if (!doctor.consultation_fee_ngn || doctor.consultation_fee_ngn <= 0) {
      throw new HttpError(404, 'That doctor has not set a consultation fee yet.');
    }
    if (doctor.hospital_id) {
      const hospital = await repository.getHospitalById(doctor.hospital_id);
      if (!hospital || !hospital.verified || isDemoRow(hospital) !== Boolean(viewerIsDemo)) {
        throw new HttpError(404, 'That doctor is not available for booking yet.');
      }
    }
    return doctor;
  }

  async function doctorRatingSummary(doctorId) {
    if (typeof repository.getDoctorRatingSummary !== 'function') {
      return { count: 0, average: 0 };
    }
    return (await repository.getDoctorRatingSummary(doctorId)) || { count: 0, average: 0 };
  }

  function hospitalIdFor(req) {
    const id = req.profile?.hospital_id;
    if (!id) throw new HttpError(404, 'No hospital is linked to this account yet.');
    return id;
  }

  // ---------------------------------------------------------------- Consent
  app.post(
    '/api/consent',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { version } = validateConsent(req.body);
      const isDemo = Boolean(req.profile.is_demo);
      const row = typeof repository.recordConsent === 'function'
        ? await repository.recordConsent(req.profile.user_id, {
            user_id: req.profile.user_id,
            version,
            accepted_at: nowIso(),
            is_demo: isDemo,
          })
        : { user_id: req.profile.user_id, version, accepted_at: nowIso(), is_demo: isDemo };
      res.status(201).json({ consent: row });
    }),
  );

  // ------------------------------------------------------- Public doctors
  app.get(
    '/api/doctors',
    maybeAuth,
    asyncHandler(async (req, res) => {
      const q = String(req.query?.q || '').trim().toLowerCase();
      const specialty = String(req.query?.specialty || '').trim().toLowerCase();
      const demoMode = Boolean(req.profile?.is_demo) || wantsDemoQuery(req);
      const rows = await repository.listDoctors({ status: 'approved' });
      const hospitals = new Map();
      const result = [];
      for (const row of rows) {
        if (isDemoRow(row) !== demoMode) continue;
        if (!row.consultation_fee_ngn || row.consultation_fee_ngn <= 0) continue;
        let hospital = null;
        if (row.hospital_id) {
          if (!hospitals.has(row.hospital_id)) {
            hospitals.set(row.hospital_id, await repository.getHospitalById(row.hospital_id));
          }
          hospital = hospitals.get(row.hospital_id);
          if (!hospital || !hospital.verified || isDemoRow(hospital) !== demoMode) continue;
        }
        if (q && !`${row.full_name || ''} ${row.specialty || ''} ${row.bio || ''}`.toLowerCase().includes(q)) {
          continue;
        }
        if (specialty && String(row.specialty || '').toLowerCase() !== specialty) continue;
        const rating = await doctorRatingSummary(row.user_id);
        result.push(serializeDoctorPublic(row, hospital, rating, ngnPerUsd));
      }
      res.json(result);
    }),
  );

  app.get(
    '/api/doctors/:id/availability',
    maybeAuth,
    asyncHandler(async (req, res) => {
      const doctorId = validateId(req.params.id, 'doctor id');
      const demoMode = Boolean(req.profile?.is_demo) || wantsDemoQuery(req);
      const doctor = await repository.getDoctorProfile(doctorId);
      if (!doctor || isDemoRow(doctor) !== demoMode) {
        throw new HttpError(404, 'That doctor is not available for booking.');
      }
      await assertDoctorBookable(doctor, demoMode);
      const slots = await repository.listAvailabilityForDoctor(doctorId);
      const appointments =
        typeof repository.listAppointmentsForDoctor === 'function'
          ? await repository.listAppointmentsForDoctor(doctorId)
          : [];
      const activeSlotIds = new Set(
        appointments
          .filter((a) => isDemoRow(a) === demoMode && ['pending_payment', 'confirmed'].includes(a.status))
          .map((a) => String(a.availability_id ?? a.availabilityId)),
      );
      const now = Date.now();
      res.json(
        slots
          .filter((slot) => isDemoRow(slot) === demoMode)
          .filter((slot) => new Date(slot.starts_at ?? slot.startsAt).getTime() > now)
          .filter((slot) => !activeSlotIds.has(String(slot.id)))
          .map((slot) => serializeAvailability(slot)),
      );
    }),
  );

  app.get(
    '/api/causes',
    asyncHandler(async (req, res) => {
      const rows = await repository.listActiveCauses();
      res.json(rows.map(serializeCause));
    }),
  );

  app.get(
    '/api/invites/:token',
    asyncHandler(async (req, res) => {
      const token = validateId(req.params.token, 'invite token');
      const invite = await repository.getInvitationByToken(token);
      if (
        !invite ||
        invite.status !== 'pending' ||
        new Date(invite.expires_at).getTime() < Date.now() ||
        isDemoRow(invite)
      ) {
        throw new HttpError(404, 'That invitation is invalid or has expired.');
      }
      const hospital = await repository.getHospitalById(invite.hospital_id);
      res.json({
        email: invite.email,
        fullName: invite.full_name,
        hospitalName: hospital?.name || 'Hospital',
      });
    }),
  );

  // -------------------------------------------------------- Hospital role
  app.post(
    '/api/hospital/onboard',
    requireHospital,
    asyncHandler(async (req, res) => {
      if (req.profile.role !== 'hospital') {
        throw new HttpError(403, 'Only a hospital account can onboard a hospital.');
      }
      if (req.profile.is_demo) {
        throw new HttpError(403, 'Demo accounts cannot onboard real hospitals.');
      }
      if (req.profile.hospital_id) {
        throw new HttpError(409, 'This account is already linked to a hospital.');
      }
      const payload = validateHospitalOnboard(req.body);
      const created = await repository.createHospital({
        ...payload,
        accepting: false,
        beds: false,
        oxygen: false,
        blood: false,
        verified: false,
        is_demo: false,
      });
      await repository.updateProfile(req.profile.user_id, { hospital_id: created.id });
      res.status(201).json({ hospital: serializeHospitalEssentials(created) });
    }),
  );

  app.get(
    '/api/hospital/dashboard',
    requireHospital,
    asyncHandler(async (req, res) => {
      const hospitalId = req.profile.hospital_id;
      if (!hospitalId) {
        return res.json({
          hospital: null,
          doctors: [],
          invites: [],
          stats: { doctors: 0, pendingDoctors: 0, appointments: 0, upcoming: 0, earnings: {} },
        });
      }
      const hospital = await repository.getHospitalById(hospitalId);
      if (!hospital) throw new HttpError(404, 'Hospital not found.');
      const demo = isDemoRow(hospital);
      if (demo !== Boolean(req.profile.is_demo)) {
        throw new HttpError(403, 'This account cannot access that hospital.');
      }
      const doctors = (typeof repository.listDoctors === 'function'
        ? await repository.listDoctors({ hospitalId })
        : []).filter((row) => isDemoRow(row) === demo);
      const invites = (typeof repository.listInvitationsForHospital === 'function'
        ? await repository.listInvitationsForHospital(hospitalId)
        : []).filter((row) => isDemoRow(row) === demo);
      const appointments = (typeof repository.listAppointmentsForHospital === 'function'
        ? await repository.listAppointmentsForHospital(hospitalId)
        : []).filter((row) => isDemoRow(row) === demo);
      const earnings = {};
      for (const appt of appointments) {
        if (appt.payment_status !== 'paid') continue;
        const currency = appt.currency || 'NGN';
        earnings[currency] = (earnings[currency] || 0) + (appt.hospital_share_minor || 0);
      }
      res.json({
        hospital: serializeHospitalEssentials(hospital),
        doctors: doctors.map((row) => serializeDoctorPrivate(row)),
        invites: invites.map((row) => ({
          id: String(row.id),
          email: row.email,
          fullName: row.full_name,
          status: row.status,
          token: row.token,
          invitePath: `/signup?type=doctor&invite=${row.token}`,
          expiresAt: row.expires_at,
          createdAt: row.created_at,
        })),
        appointments: await enrichAppointments(appointments),
        stats: {
          doctors: doctors.length,
          pendingDoctors: doctors.filter((d) => d.status !== 'approved').length,
          appointments: appointments.length,
          upcoming: appointments.filter(
            (a) => ['pending_payment', 'confirmed'].includes(a.status) && new Date(a.starts_at).getTime() > Date.now(),
          ).length,
          earnings,
        },
      });
    }),
  );

  app.post(
    '/api/hospital/doctors/invite',
    requireHospital,
    asyncHandler(async (req, res) => {
      if (req.profile.role !== 'hospital') {
        throw new HttpError(403, 'Only a hospital account can invite doctors.');
      }
      const hospitalId = hospitalIdFor(req);
      const hospital = await repository.getHospitalById(hospitalId);
      if (!hospital) throw new HttpError(404, 'Hospital not found.');
      if (req.profile.is_demo || isDemoRow(hospital)) {
        throw new HttpError(403, 'Demo hospitals cannot invite real doctors.');
      }
      const { email, fullName } = validateInvite(req.body);
      const existing = typeof repository.getPendingInvitation === 'function'
        ? await repository.getPendingInvitation(hospitalId, email)
        : null;
      if (existing) throw new HttpError(409, 'There is already a pending invite for that email.');
      const token = randomUUID();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString();
      const invite = await repository.createInvitation({
        hospital_id: hospitalId,
        email,
        full_name: fullName,
        token,
        status: 'pending',
        invited_by: req.profile.user_id,
        expires_at: expiresAt,
        created_at: nowIso(),
        is_demo: false,
      });
      res.status(201).json({
        invite: {
          id: String(invite.id),
          email: invite.email,
          fullName: invite.full_name,
          status: invite.status,
          token: invite.token,
          invitePath: `/signup?type=doctor&invite=${invite.token}`,
          expiresAt: invite.expires_at,
          createdAt: invite.created_at,
        },
      });
    }),
  );

  app.delete(
    '/api/hospital/invites/:id',
    requireHospital,
    asyncHandler(async (req, res) => {
      const hospitalId = hospitalIdFor(req);
      const id = validateId(req.params.id, 'invite id');
      const invite = await repository.getInvitationById(id);
      if (
        !invite ||
        String(invite.hospital_id) !== String(hospitalId) ||
        isDemoRow(invite) !== Boolean(req.profile.is_demo)
      ) {
        throw new HttpError(404, 'Invitation not found.');
      }
      await repository.updateInvitation(id, { status: 'revoked' });
      res.status(204).end();
    }),
  );

  app.delete(
    '/api/hospital/doctors/:doctorId',
    requireHospital,
    asyncHandler(async (req, res) => {
      const hospitalId = hospitalIdFor(req);
      const doctorId = validateId(req.params.doctorId, 'doctor id');
      const doctor = await repository.getDoctorProfile(doctorId);
      if (
        !doctor ||
        String(doctor.hospital_id) !== String(hospitalId) ||
        isDemoRow(doctor) !== Boolean(req.profile.is_demo)
      ) {
        throw new HttpError(404, 'Doctor not found at this hospital.');
      }
      await repository.updateDoctorProfile(doctorId, { hospital_id: null });
      await repository.updateProfile(doctorId, { hospital_id: null });
      await notify(
        [doctorId],
        null,
        'account',
        'Hospital affiliation updated',
        'Your hospital has removed your affiliation from their team.',
        null,
        isDemoRow(doctor),
      );
      res.status(204).end();
    }),
  );

  app.post(
    '/api/invites/accept',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const { token } = validateInviteAccept(req.body);
      const invite = await repository.getInvitationByToken(token);
      if (!invite || invite.status !== 'pending' || new Date(invite.expires_at).getTime() < Date.now()) {
        throw new HttpError(404, 'That invitation is invalid or has expired.');
      }
      const accountEmail = String(req.profile.email || req.user?.email || '').toLowerCase();
      if (invite.email.toLowerCase() !== accountEmail) {
        throw new HttpError(403, 'This invitation was sent to a different email address.');
      }
      const inviteHospital = await repository.getHospitalById(invite.hospital_id);
      if (!inviteHospital || isDemoRow(inviteHospital) !== Boolean(req.profile.is_demo)) {
        throw new HttpError(404, 'That invitation is invalid or has expired.');
      }
      await repository.upsertDoctorProfile(req.profile.user_id, {
        hospital_id: invite.hospital_id,
        email: accountEmail,
        full_name: req.profile.full_name || invite.full_name || '',
        phone: req.profile.phone || '',
        is_demo: Boolean(req.profile.is_demo),
      });
      await repository.updateProfile(req.profile.user_id, { hospital_id: invite.hospital_id });
      await repository.updateInvitation(invite.id, {
        status: 'accepted',
        accepted_at: nowIso(),
        accepted_by: req.profile.user_id,
      });
      res.json({ accepted: true, hospitalId: invite.hospital_id });
    }),
  );

  // ---------------------------------------------------------- Doctor role
  app.get(
    '/api/doctor/profile',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const row = await repository.getDoctorProfile(req.profile.user_id);
      const profile = await repository.getProfile(req.profile.user_id);
      res.json({ doctor: serializeDoctorPrivate(row, profile) });
    }),
  );

  app.put(
    '/api/doctor/profile',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const patch = validateDoctorProfile(req.body);
      const profile = await repository.getProfile(req.profile.user_id);
      const doctor = await repository.upsertDoctorProfile(req.profile.user_id, {
        email: profile?.email || req.user?.email || '',
        full_name: patch.full_name ?? profile?.full_name ?? '',
        phone: patch.phone ?? profile?.phone ?? '',
        hospital_id: req.profile.hospital_id ?? null,
        is_demo: Boolean(req.profile.is_demo),
        ...(patch.specialty !== undefined ? { specialty: patch.specialty } : {}),
        ...(patch.bio !== undefined ? { bio: patch.bio } : {}),
        ...(patch.consultation_fee_ngn !== undefined
          ? { consultation_fee_ngn: patch.consultation_fee_ngn }
          : {}),
      });
      const profilePatch = {};
      if (patch.full_name !== undefined) profilePatch.full_name = patch.full_name;
      if (patch.phone !== undefined) profilePatch.phone = patch.phone;
      if (Object.keys(profilePatch).length > 0) {
        await repository.updateProfile(req.profile.user_id, profilePatch);
      }
      res.json({ doctor: serializeDoctorPrivate(doctor, { ...profile, ...profilePatch }) });
    }),
  );

  app.post(
    '/api/doctor/credentials',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const { fileName, buffer, sizeBytes, sha256 } = validateCredentialUpload(req.body);
      const crypto = requireCipher();
      const profile = await repository.getProfile(req.profile.user_id);
      const credentialId = randomUUID();
      const storagePath = `${req.profile.user_id}/${credentialId}.pdf.enc`;
      const encrypted = crypto.encryptBuffer(buffer);
      await repository.uploadCredentialFile(storagePath, encrypted);
      const credential = await repository.createCredential({
        id: credentialId,
        doctor_id: req.profile.user_id,
        file_name: fileName,
        storage_path: storagePath,
        size_bytes: sizeBytes,
        sha256,
        uploaded_at: nowIso(),
        is_demo: Boolean(req.profile.is_demo),
      });
      const doctor = await repository.upsertDoctorProfile(req.profile.user_id, {
        email: profile?.email || req.user?.email || '',
        full_name: profile?.full_name || '',
        phone: profile?.phone || '',
        hospital_id: req.profile.hospital_id ?? null,
        is_demo: Boolean(req.profile.is_demo),
        credential_id: credentialId,
        status: 'pending',
        rejection_reason: '',
      });
      res.status(201).json({
        credential: serializeCredential(credential),
        doctor: serializeDoctorPrivate(doctor, profile),
      });
    }),
  );

  app.get(
    '/api/doctor/credentials/file',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const doctor = await repository.getDoctorProfile(req.profile.user_id);
      if (!doctor?.credential_id) throw new HttpError(404, 'No credential uploaded yet.');
      const credential = await repository.getCredentialById(doctor.credential_id);
      if (!credential) throw new HttpError(404, 'Credential not found.');
      const crypto = requireCipher();
      const encrypted = await repository.downloadCredentialFile(credential.storage_path);
      const decrypted = crypto.decryptBuffer(encrypted);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${credential.file_name || 'credential.pdf'}"`);
      res.setHeader('Content-Length', String(decrypted.length));
      res.send(decrypted);
    }),
  );

  app.get(
    '/api/doctor/availability',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const demo = Boolean(req.profile.is_demo);
      const slots = (await repository.listAvailabilityForDoctor(req.profile.user_id)).filter(
        (slot) => isDemoRow(slot) === demo,
      );
      const appointments = (await repository.listAppointmentsForDoctor(req.profile.user_id)).filter(
        (a) => isDemoRow(a) === demo,
      );
      const active = new Set(
        appointments
          .filter((a) => ['pending_payment', 'confirmed'].includes(a.status))
          .map((a) => String(a.availability_id ?? a.availabilityId)),
      );
      res.json(slots.map((slot) => serializeAvailability(slot, active.has(String(slot.id)))));
    }),
  );

  app.post(
    '/api/doctor/availability',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const { startsAt, endsAt } = validateAvailability(req.body);
      const profile = await repository.getProfile(req.profile.user_id);
      await repository.upsertDoctorProfile(req.profile.user_id, {
        email: profile?.email || req.user?.email || '',
        full_name: profile?.full_name || '',
        phone: profile?.phone || '',
        hospital_id: req.profile.hospital_id ?? null,
        is_demo: Boolean(req.profile.is_demo),
      });
      const row = await repository.createAvailability({
        doctor_id: req.profile.user_id,
        starts_at: startsAt,
        ends_at: endsAt,
        created_at: nowIso(),
        is_demo: Boolean(req.profile.is_demo),
      });
      res.status(201).json({ slot: serializeAvailability(row) });
    }),
  );

  app.delete(
    '/api/doctor/availability/:id',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'availability id');
      const slot = await repository.getAvailabilityById(id);
      if (
        !slot ||
        String(slot.doctor_id) !== String(req.profile.user_id) ||
        isDemoRow(slot) !== Boolean(req.profile.is_demo)
      ) {
        throw new HttpError(404, 'Availability slot not found.');
      }
      const appointments = await repository.listAppointmentsForDoctor(req.profile.user_id);
      if (
        appointments.some(
          (a) => String(a.availability_id) === String(id) && ['pending_payment', 'confirmed'].includes(a.status),
        )
      ) {
        throw new HttpError(409, 'That slot is booked and cannot be removed.');
      }
      await repository.deleteAvailability(id);
      res.status(204).end();
    }),
  );

  app.get(
    '/api/doctor/appointments',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const rows = (await repository.listAppointmentsForDoctor(req.profile.user_id)).filter(
        (row) => isDemoRow(row) === Boolean(req.profile.is_demo),
      );
      res.json(await enrichAppointments(rows));
    }),
  );

  app.patch(
    '/api/doctor/appointments/:id/complete',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'appointment id');
      const appointment = await getOwnedAppointment(id, req.profile);
      if (String(appointment.doctor_id) !== String(req.profile.user_id)) {
        throw new HttpError(403, 'Only the doctor can complete this consultation.');
      }
      if (appointment.status !== 'confirmed') {
        throw new HttpError(400, 'Only confirmed consultations can be completed.');
      }
      const updated = await repository.updateAppointment(id, {
        status: 'completed',
        completed_at: nowIso(),
        updated_at: nowIso(),
      });
      await notify(
        [updated.patient_id],
        updated.id,
        'consultation',
        isDemoRow(updated) ? 'Demo consultation completed' : 'Consultation completed',
        isDemoRow(updated)
          ? 'Your demo consultation is complete.'
          : 'Your consultation is complete. You can now rate your doctor.',
        null,
        isDemoRow(updated),
      );
      const [serialized] = await enrichAppointments([updated]);
      res.json(serialized);
    }),
  );

  app.get(
    '/api/appointments/:id/notes',
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'appointment id');
      await getOwnedAppointment(id, req.profile);
      const note = await repository.getConsultationNote(id);
      res.json(serializeNote(note, cipher));
    }),
  );

  app.put(
    '/api/appointments/:id/notes',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'appointment id');
      const appointment = await repository.getAppointmentById(id);
      if (!appointment || isDemoRow(appointment) !== Boolean(req.profile.is_demo)) {
        throw new HttpError(404, 'Appointment not found.');
      }
      if (String(appointment.doctor_id) !== String(req.profile.user_id)) {
        throw new HttpError(403, 'Only the treating doctor can write consultation notes.');
      }
      const { notes } = validateNote(req.body);
      const crypto = requireCipher();
      const row = await repository.upsertConsultationNote({
        appointment_id: id,
        doctor_id: req.profile.user_id,
        notes_encrypted: crypto.encryptText(notes),
        is_demo: isDemoRow(appointment),
        updated_at: nowIso(),
      });
      res.json(serializeNote(row, cipher));
    }),
  );

  app.get(
    '/api/doctor/dashboard',
    requireDoctor,
    asyncHandler(async (req, res) => {
      const rows = (await repository.listAppointmentsForDoctor(req.profile.user_id)).filter(
        (row) => isDemoRow(row) === Boolean(req.profile.is_demo),
      );
      const earnings = {};
      const commissions = {};
      const donations = {};
      for (const appt of rows) {
        if (appt.payment_status !== 'paid' && appt.payment_status !== 'refunded') continue;
        if (appt.payment_status === 'refunded') continue;
        const currency = appt.currency || 'NGN';
        earnings[currency] = (earnings[currency] || 0) + (appt.doctor_share_minor || 0);
        commissions[currency] = (commissions[currency] || 0) + (appt.platform_share_minor || 0);
        donations[currency] = (donations[currency] || 0) + (appt.donation_minor || 0);
      }
      const rating = await doctorRatingSummary(req.profile.user_id);
      res.json({
        stats: {
          total: rows.length,
          upcoming: rows.filter((a) => ['pending_payment', 'confirmed'].includes(a.status)).length,
          completed: rows.filter((a) => a.status === 'completed').length,
          cancelled: rows.filter((a) => a.status === 'cancelled').length,
          earnings,
          platformCommissions: commissions,
          donations,
          ratingCount: rating.count || 0,
          averageRating: (rating.count || 0) >= 50 ? Math.round((rating.average || 0) * 100) / 100 : null,
        },
        appointments: await enrichAppointments(rows),
      });
    }),
  );

  // --------------------------------------------------------- Patient role
  app.get(
    '/api/patient/profile',
    requireUser,
    asyncHandler(async (req, res) => {
      const profile = await repository.getProfile(req.profile.user_id);
      const health = typeof repository.getPatientProfile === 'function'
        ? await repository.getPatientProfile(req.profile.user_id)
        : null;
      let medicalHistory = '';
      if (health?.medical_history_encrypted && cipher) {
        try {
          medicalHistory = cipher.decryptText(health.medical_history_encrypted);
        } catch {
          medicalHistory = '';
        }
      }
      res.json({
        profile: {
          fullName: profile?.full_name || '',
          email: profile?.email || req.user?.email || '',
          phone: profile?.phone || '',
          dateOfBirth: health?.date_of_birth || '',
          bloodGroup: health?.blood_group || '',
          medicalHistory,
        },
      });
    }),
  );

  app.put(
    '/api/patient/profile',
    requireUser,
    asyncHandler(async (req, res) => {
      const patch = validatePatientProfile(req.body);
      const profilePatch = {};
      if (patch.full_name !== undefined) profilePatch.full_name = patch.full_name;
      if (patch.phone !== undefined) profilePatch.phone = patch.phone;
      if (Object.keys(profilePatch).length > 0) {
        await repository.updateProfile(req.profile.user_id, profilePatch);
      }
      const healthPatch = {};
      if (patch.date_of_birth !== undefined) healthPatch.date_of_birth = patch.date_of_birth;
      if (patch.blood_group !== undefined) healthPatch.blood_group = patch.blood_group;
      if (patch.medical_history !== undefined) {
        healthPatch.medical_history_encrypted = requireCipher().encryptText(patch.medical_history);
      }
      if (Object.keys(healthPatch).length > 0 && typeof repository.upsertPatientProfile === 'function') {
        healthPatch.is_demo = Boolean(req.profile.is_demo);
        await repository.upsertPatientProfile(req.profile.user_id, healthPatch);
      }
      const profile = await repository.getProfile(req.profile.user_id);
      const health = typeof repository.getPatientProfile === 'function'
        ? await repository.getPatientProfile(req.profile.user_id)
        : null;
      let medicalHistory = '';
      if (health?.medical_history_encrypted && cipher) {
        try {
          medicalHistory = cipher.decryptText(health.medical_history_encrypted);
        } catch {
          medicalHistory = '';
        }
      }
      res.json({
        profile: {
          fullName: profile?.full_name || '',
          email: profile?.email || req.user?.email || '',
          phone: profile?.phone || '',
          dateOfBirth: health?.date_of_birth || '',
          bloodGroup: health?.blood_group || '',
          medicalHistory,
        },
      });
    }),
  );

  app.get(
    '/api/patient/appointments',
    requireUser,
    asyncHandler(async (req, res) => {
      const rows = (await repository.listAppointmentsForPatient(req.profile.user_id)).filter(
        (row) => isDemoRow(row) === Boolean(req.profile.is_demo),
      );
      res.json(await enrichAppointments(rows));
    }),
  );

  app.get(
    '/api/patient/dashboard',
    requireUser,
    asyncHandler(async (req, res) => {
      const rows = (await repository.listAppointmentsForPatient(req.profile.user_id)).filter(
        (row) => isDemoRow(row) === Boolean(req.profile.is_demo),
      );
      const paid = {};
      const donations = {};
      for (const appt of rows) {
        if (appt.payment_status !== 'paid') continue;
        const currency = appt.currency || 'NGN';
        paid[currency] = (paid[currency] || 0) + (appt.total_minor || 0);
        donations[currency] = (donations[currency] || 0) + (appt.donation_minor || 0);
      }
      const notifications = (typeof repository.listNotificationsForUser === 'function'
        ? await repository.listNotificationsForUser(req.profile.user_id)
        : []).filter((n) => isDemoRow(n) === Boolean(req.profile.is_demo));
      res.json({
        stats: {
          total: rows.length,
          upcoming: rows.filter((a) => ['pending_payment', 'confirmed'].includes(a.status)).length,
          completed: rows.filter((a) => a.status === 'completed').length,
          paid,
          donations,
        },
        appointments: await enrichAppointments(rows),
        notifications,
      });
    }),
  );

  app.get(
    '/api/patient/receipts',
    requireUser,
    asyncHandler(async (req, res) => {
      const rows = (await repository.listAppointmentsForPatient(req.profile.user_id)).filter(
        (a) =>
          isDemoRow(a) === Boolean(req.profile.is_demo) &&
          (a.payment_status === 'paid' || a.payment_status === 'refunded'),
      );
      const serialized = await enrichAppointments(rows);
      res.json(
        serialized.map((appt) => ({
          appointmentId: appt.id,
          receiptNumber: appt.receiptNumber,
          issuedAt: appt.completedAt || appt.createdAt,
          status: appt.paymentStatus,
          currency: appt.currency,
          consultationFeeMinor: appt.feeMinor,
          donationMinor: appt.donationMinor,
          totalMinor: appt.totalMinor,
          doctorShareMinor: appt.doctorShareMinor,
          platformCommissionMinor: appt.platformShareMinor,
          hospitalShareMinor: appt.hospitalShareMinor,
          donationCauseName: appt.donationCauseName,
          paymentReference: appt.paymentReference,
        })),
      );
    }),
  );

  app.post(
    '/api/appointments',
    requireUser,
    asyncHandler(async (req, res) => {
      const payload = validateAppointmentCreate(req.body);
      const viewerIsDemo = Boolean(req.profile.is_demo);
      const doctor = await assertDoctorBookable(
        await repository.getDoctorProfile(payload.doctorId),
        viewerIsDemo,
      );
      const slot = await repository.getAvailabilityById(payload.availabilityId);
      if (
        !slot ||
        String(slot.doctor_id) !== String(doctor.user_id) ||
        isDemoRow(slot) !== viewerIsDemo
      ) {
        throw new HttpError(404, 'That availability slot was not found.');
      }
      if (new Date(slot.starts_at ?? slot.startsAt).getTime() <= Date.now()) {
        throw new HttpError(400, 'That availability slot is no longer available.');
      }
      const existing = typeof repository.getActiveAppointmentForAvailability === 'function'
        ? await repository.getActiveAppointmentForAvailability(payload.availabilityId)
        : null;
      if (existing) throw new HttpError(409, 'That slot has just been booked. Choose another time.');

      let cause = null;
      if (payload.includeDonation && !viewerIsDemo) {
        cause = await repository.getCauseById(payload.donationCauseId);
        if (!cause || !cause.active) {
          throw new HttpError(400, 'That donation cause is not available.');
        }
      }

      const startsAt = slot.starts_at ?? slot.startsAt;
      const endsAt = slot.ends_at ?? slot.endsAt;
      const base = {
        patient_id: req.profile.user_id,
        doctor_id: doctor.user_id,
        hospital_id: doctor.hospital_id || null,
        availability_id: payload.availabilityId,
        starts_at: startsAt,
        ends_at: endsAt,
        currency: payload.currency,
        is_emergency: payload.isEmergency,
        is_demo: viewerIsDemo,
        donation_cause_id: payload.isEmergency || viewerIsDemo ? null : payload.donationCauseId,
        created_at: nowIso(),
        updated_at: nowIso(),
      };

      let appointment;
      if (viewerIsDemo) {
        // Demo bookings never take payment, never allocate a real video room
        // and only notify the demo accounts involved.
        appointment = await repository.createAppointment({
          ...base,
          is_emergency: payload.isEmergency,
          status: 'confirmed',
          fee_minor: 0,
          donation_minor: 0,
          total_minor: 0,
          doctor_share_minor: 0,
          platform_share_minor: 0,
          hospital_share_minor: 0,
          payment_status: 'not_required',
          payment_reference: null,
          video_link: null,
        });
        await scheduleConfirmedNotifications(
          appointment,
          doctor.full_name,
          req.profile.full_name,
        );
      } else if (payload.isEmergency) {
        appointment = {
          ...base,
          status: 'confirmed',
          fee_minor: 0,
          donation_minor: 0,
          total_minor: 0,
          doctor_share_minor: 0,
          platform_share_minor: 0,
          hospital_share_minor: 0,
          payment_status: 'not_required',
          payment_reference: null,
          video_link: null,
        };
        appointment = await repository.createAppointment(appointment);
        appointment = await repository.updateAppointment(appointment.id, {
          video_link: videoLinkFor(appointment.id),
        });
        await scheduleConfirmedNotifications(
          appointment,
          doctor.full_name,
          req.profile.full_name,
        );
      } else {
        const feeMinor = payload.currency === 'USD'
          ? Math.max(1, Math.round(doctor.consultation_fee_ngn / ngnPerUsd))
          : doctor.consultation_fee_ngn;
        const platformShare = roundShare(feeMinor, SHARES.platform);
        const hospitalShare = doctor.hospital_id ? roundShare(feeMinor, SHARES.hospital) : 0;
        const doctorShare = feeMinor - platformShare - hospitalShare;
        const donationMinor = payload.includeDonation ? roundShare(feeMinor, SHARES.donation) : 0;
        appointment = await repository.createAppointment({
          ...base,
          status: 'pending_payment',
          fee_minor: feeMinor,
          donation_minor: donationMinor,
          total_minor: feeMinor + donationMinor,
          doctor_share_minor: doctorShare,
          platform_share_minor: platformShare,
          hospital_share_minor: hospitalShare,
          payment_status: 'pending',
          payment_reference: null,
          video_link: null,
        });
      }
      const [serialized] = await enrichAppointments([appointment]);
      res.status(201).json({ appointment: serialized });
    }),
  );

  app.get(
    '/api/appointments',
    requireAuth,
    asyncHandler(async (req, res) => {
      const role = req.profile.role;
      let rows = [];
      if (role === 'doctor') rows = await repository.listAppointmentsForDoctor(req.profile.user_id);
      else rows = await repository.listAppointmentsForPatient(req.profile.user_id);
      rows = rows.filter((row) => isDemoRow(row) === Boolean(req.profile.is_demo));
      res.json(await enrichAppointments(rows));
    }),
  );

  app.get(
    '/api/appointments/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'appointment id');
      const appointment = await getOwnedAppointment(id, req.profile);
      const [serialized] = await enrichAppointments([appointment]);
      res.json(serialized);
    }),
  );

  app.patch(
    '/api/appointments/:id/reschedule',
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'appointment id');
      const { availabilityId } = validateReschedule(req.body);
      const appointment = await getOwnedAppointment(id, req.profile);
      if (!['pending_payment', 'confirmed'].includes(appointment.status)) {
        throw new HttpError(400, 'Only upcoming appointments can be rescheduled.');
      }
      const slot = await repository.getAvailabilityById(availabilityId);
      if (
        !slot ||
        String(slot.doctor_id) !== String(appointment.doctor_id) ||
        isDemoRow(slot) !== isDemoRow(appointment)
      ) {
        throw new HttpError(404, 'That availability slot was not found.');
      }
      if (new Date(slot.starts_at).getTime() <= Date.now()) {
        throw new HttpError(400, 'Choose a future availability slot.');
      }
      const existing = typeof repository.getActiveAppointmentForAvailability === 'function'
        ? await repository.getActiveAppointmentForAvailability(availabilityId)
        : null;
      if (existing && String(existing.id) !== String(id)) {
        throw new HttpError(409, 'That slot is already booked. Choose another time.');
      }
      const updated = await repository.updateAppointment(id, {
        availability_id: availabilityId,
        starts_at: slot.starts_at,
        ends_at: slot.ends_at,
        updated_at: nowIso(),
      });
      if (typeof repository.deleteScheduledNotificationsForAppointment === 'function') {
        try {
          await repository.deleteScheduledNotificationsForAppointment(id);
        } catch {
          // non-fatal
        }
      }
      if (updated.status === 'confirmed') {
        const doctor = await repository.getDoctorProfile(updated.doctor_id);
        const patient = await repository.getProfile(updated.patient_id);
        await scheduleConfirmedNotifications(updated, doctor?.full_name, patient?.full_name);
      }
      const [serialized] = await enrichAppointments([updated]);
      res.json(serialized);
    }),
  );

  app.post(
    '/api/appointments/:id/cancel',
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'appointment id');
      const { reason } = validateCancel(req.body);
      const appointment = await getOwnedAppointment(id, req.profile);
      if (appointment.status === 'completed') {
        throw new HttpError(400, 'Completed consultations cannot be cancelled.');
      }
      if (appointment.status === 'cancelled') {
        const [serialized] = await enrichAppointments([appointment]);
        return res.json(serialized);
      }
      let refund = null;
      const wasPaid = appointment.payment_status === 'paid';
      if (wasPaid && !appointment.is_emergency && !isDemoRow(appointment)) {
        const provider = requirePayments();
        refund = await provider.refund({
          reference: appointment.payment_reference,
          amountMinor: appointment.total_minor,
          reason: reason || 'Appointment cancelled',
        });
        if (typeof repository.createRefund === 'function') {
          await repository.createRefund({
            appointment_id: id,
            payment_reference: appointment.payment_reference,
            amount_minor: appointment.total_minor,
            currency: appointment.currency,
            status: refund.status || 'processed',
            reason: reason || 'Appointment cancelled',
            created_at: nowIso(),
          });
        }
      }
      const updated = await repository.updateAppointment(id, {
        status: 'cancelled',
        availability_id: null,
        cancelled_at: nowIso(),
        cancellation_reason: reason,
        payment_status: wasPaid ? 'refunded' : appointment.payment_status === 'pending' ? 'failed' : appointment.payment_status,
        updated_at: nowIso(),
      });
      const otherParty =
        String(req.profile.user_id) === String(appointment.patient_id)
          ? appointment.doctor_id
          : appointment.patient_id;
      await notify(
        [otherParty],
        id,
        'cancellation',
        isDemoRow(appointment) ? 'Demo consultation cancelled' : 'Consultation cancelled',
        reason
          ? `Cancelled: ${reason}`
          : isDemoRow(appointment)
            ? 'A demo consultation was cancelled.'
            : 'A consultation was cancelled.',
        null,
        isDemoRow(appointment),
      );
      const [serialized] = await enrichAppointments([updated]);
      res.json({ ...serialized, refund });
    }),
  );

  app.post(
    '/api/appointments/:id/rating',
    requireUser,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'appointment id');
      const { rating, comment } = validateRating(req.body);
      const appointment = await repository.getAppointmentById(id);
      if (!appointment || isDemoRow(appointment) !== Boolean(req.profile.is_demo)) {
        throw new HttpError(404, 'Appointment not found.');
      }
      if (String(appointment.patient_id) !== String(req.profile.user_id)) {
        throw new HttpError(403, 'Only the patient can rate this consultation.');
      }
      if (appointment.status !== 'completed') {
        throw new HttpError(400, 'You can rate a doctor only after a completed consultation.');
      }
      const existing = await repository.getRatingByAppointment(id);
      if (existing) throw new HttpError(409, 'You have already rated this consultation.');
      const row = await repository.createRating({
        appointment_id: id,
        doctor_id: appointment.doctor_id,
        patient_id: req.profile.user_id,
        rating,
        comment,
        is_demo: isDemoRow(appointment),
        created_at: nowIso(),
      });
      res.status(201).json({
        id: String(row.id),
        appointmentId: id,
        doctorId: String(row.doctor_id),
        rating: row.rating,
        comment: row.comment || '',
        createdAt: row.created_at,
      });
    }),
  );

  // ------------------------------------------------------------ Payments
  app.post(
    '/api/payments/initialize',
    requireUser,
    asyncHandler(async (req, res) => {
      const { appointmentId } = validatePaymentInitialize(req.body);
      const appointment = await repository.getAppointmentById(appointmentId);
      if (
        !appointment ||
        isDemoRow(appointment) !== Boolean(req.profile.is_demo)
      ) {
        throw new HttpError(404, 'Appointment not found.');
      }
      if (String(appointment.patient_id) !== String(req.profile.user_id)) {
        throw new HttpError(403, 'You can only pay for your own appointment.');
      }
      if (isDemoRow(appointment)) {
        return res.json({ free: true, alreadyPaid: true, demo: true });
      }
      if (appointment.is_emergency || appointment.payment_status === 'not_required') {
        return res.json({ free: true, alreadyPaid: true });
      }
      if (appointment.payment_status === 'paid') {
        return res.json({ alreadyPaid: true });
      }
      if (appointment.status !== 'pending_payment') {
        throw new HttpError(400, 'This appointment can no longer be paid.');
      }
      const provider = requirePayments();
      const reference = `SOT-${randomUUID()}`;
      const paymentRow = await repository.createPayment({
        appointment_id: appointmentId,
        reference,
        amount_minor: appointment.total_minor,
        currency: appointment.currency,
        status: 'pending',
        provider: provider.name || 'paystack',
        created_at: nowIso(),
      });
      let initialized;
      try {
        initialized = await provider.initialize({
          email: req.user?.email || req.profile.email,
          amountMinor: appointment.total_minor,
          currency: appointment.currency,
          reference,
          metadata: { appointmentId, patientId: req.profile.user_id },
        });
      } catch (error) {
        await repository.updatePayment(paymentRow.id, { status: 'failed', updated_at: nowIso() });
        throw error;
      }
      await repository.updatePayment(paymentRow.id, {
        authorization_url: initialized.authorizationUrl,
        access_code: initialized.accessCode || null,
        updated_at: nowIso(),
      });
      res.json({
        reference,
        authorizationUrl: initialized.authorizationUrl,
        amountMinor: appointment.total_minor,
        currency: appointment.currency,
      });
    }),
  );

  async function verifyAndFinalizePayment(reference, expectedPayment = null) {
    const payment = expectedPayment || (await repository.getPaymentByReference(reference));
    if (!payment) throw new HttpError(404, 'Payment reference not found.');
    const appointment = await repository.getAppointmentById(payment.appointment_id);
    if (!appointment) throw new HttpError(404, 'Appointment not found.');
    if (
      payment.status === 'success' &&
      ['paid', 'refunded'].includes(appointment.payment_status)
    ) {
      return { payment, appointment, alreadyVerified: true };
    }
    const provider = requirePayments();
    const verified = await provider.verify(reference);
    const amountMatches = Number(verified.amount) === Number(payment.amount_minor);
    const currencyMatches = String(verified.currency || '').toUpperCase() === String(payment.currency).toUpperCase();
    if (verified.status !== 'success' || !amountMatches || !currencyMatches) {
      await repository.updatePayment(payment.id, { status: 'failed', updated_at: nowIso() });
      throw new HttpError(400, 'Payment could not be verified by the server.');
    }
    const updatedPayment = await repository.updatePayment(payment.id, {
      status: 'success',
      verified_at: nowIso(),
      updated_at: nowIso(),
    });
    // A payment that arrives after cancellation must never resurrect a cancelled
    // appointment: refund it in full instead.
    if (appointment.status === 'cancelled') {
      let refund;
      try {
        refund = await provider.refund({
          reference,
          amountMinor: payment.amount_minor,
          reason: 'Appointment cancelled before payment completed',
        });
      } catch {
        throw new HttpError(
          502,
          'The appointment was cancelled but the automatic refund failed. Please contact support.',
        );
      }
      if (typeof repository.createRefund === 'function') {
        await repository.createRefund({
          appointment_id: appointment.id,
          payment_reference: reference,
          amount_minor: payment.amount_minor,
          currency: payment.currency,
          status: refund?.status || 'processed',
          reason: 'Appointment cancelled before payment completed',
          created_at: nowIso(),
        });
      }
      const refundedAppointment = await repository.updateAppointment(appointment.id, {
        payment_status: 'refunded',
        updated_at: nowIso(),
      });
      return {
        payment: updatedPayment,
        appointment: refundedAppointment || appointment,
        alreadyVerified: false,
        refunded: true,
      };
    }
    let updatedAppointment = appointment;
    const previousStatus = appointment.status;
    if (appointment.payment_status !== 'paid') {
      const patch = {
        payment_status: 'paid',
        payment_reference: reference,
        updated_at: nowIso(),
      };
      if (previousStatus === 'pending_payment') {
        patch.status = 'confirmed';
        patch.video_link = videoLinkFor(appointment.id);
      }
      updatedAppointment = await repository.updateAppointment(appointment.id, patch);
      if (updatedAppointment.status === 'confirmed' && previousStatus === 'pending_payment') {
        const doctor = await repository.getDoctorProfile(updatedAppointment.doctor_id);
        const patient = await repository.getProfile(updatedAppointment.patient_id);
        await scheduleConfirmedNotifications(updatedAppointment, doctor?.full_name, patient?.full_name);
      }
    }
    return { payment: updatedPayment, appointment: updatedAppointment, alreadyVerified: false };
  }

  app.post(
    '/api/payments/verify',
    requireUser,
    asyncHandler(async (req, res) => {
      const { reference } = validatePaymentVerify(req.body);
      const payment = await repository.getPaymentByReference(reference);
      if (!payment) throw new HttpError(404, 'Payment reference not found.');
      const appointment = await repository.getAppointmentById(payment.appointment_id);
      if (
        !appointment ||
        isDemoRow(appointment) !== Boolean(req.profile.is_demo) ||
        String(appointment.patient_id) !== String(req.profile.user_id)
      ) {
        throw new HttpError(403, 'You cannot verify that payment.');
      }
      if (isDemoRow(appointment)) {
        throw new HttpError(400, 'Demo appointments do not require payment.');
      }
      const result = await verifyAndFinalizePayment(reference, payment);
      const [serialized] = await enrichAppointments([result.appointment]);
      res.json({
        verified: true,
        alreadyVerified: result.alreadyVerified,
        appointment: serialized,
        payment: {
          reference: result.payment.reference,
          status: result.payment.status,
          amountMinor: result.payment.amount_minor,
          currency: result.payment.currency,
        },
      });
    }),
  );

  app.post(
    '/api/payments/webhook',
    asyncHandler(async (req, res) => {
      const provider = requirePayments();
      let event;
      try {
        event = provider.verifyWebhook(req.rawBody, req.get('x-paystack-signature'));
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(401, 'Invalid webhook signature.');
      }
      if (event?.event !== 'charge.success') return res.json({ received: true });
      const reference = event?.data?.reference;
      if (!reference) return res.json({ received: true });
      const payment = await repository.getPaymentByReference(reference);
      if (!payment) return res.json({ received: true });
      if (
        event.data.amount !== undefined &&
        Number(event.data.amount) !== Number(payment.amount_minor)
      ) {
        return res.json({ received: true });
      }
      try {
        await verifyAndFinalizePayment(reference, payment);
      } catch {
        // Provider verification failed; appointment remains unconfirmed.
      }
      res.json({ received: true });
    }),
  );

  // -------------------------------------------------------------- Reports
  app.post(
    '/api/reports',
    requireAuth,
    asyncHandler(async (req, res) => {
      const payload = validateReport(req.body);
      if (payload.appointmentId) {
        await getOwnedAppointment(payload.appointmentId, req.profile);
      }
      const row = await repository.createReport({
        reporter_id: req.profile.user_id,
        appointment_id: payload.appointmentId,
        category: payload.category,
        description: payload.description,
        status: 'open',
        is_demo: Boolean(req.profile.is_demo),
        created_at: nowIso(),
        updated_at: nowIso(),
      });
      res.status(201).json(serializeReport(row));
    }),
  );

  app.get(
    '/api/reports/mine',
    requireAuth,
    asyncHandler(async (req, res) => {
      const rows = (await repository.listReportsForUser(req.profile.user_id)).filter(
        (row) => isDemoRow(row) === Boolean(req.profile.is_demo),
      );
      res.json(rows.map((row) => serializeReport(row)));
    }),
  );

  // ---------------------------------------------------------------- Admin
  app.get(
    '/api/admin/dashboard',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const [allHospitals, allDoctors, allAppointments, allReports, causes] = await Promise.all([
        repository.listAllHospitals(),
        repository.listDoctors({}),
        typeof repository.listAllAppointments === 'function'
          ? await repository.listAllAppointments()
          : [],
        typeof repository.listAllReports === 'function'
          ? await repository.listAllReports()
          : [],
        typeof repository.listAllCauses === 'function'
          ? await repository.listAllCauses()
          : [],
      ]);
      // The admin area is for real platform data; seeded demo rows stay isolated.
      const hospitals = allHospitals.filter((row) => !isDemoRow(row));
      const doctors = allDoctors.filter((row) => !isDemoRow(row));
      const appointments = allAppointments.filter((row) => !isDemoRow(row));
      const reports = allReports.filter((row) => !isDemoRow(row));
      const totals = {};
      const commissions = {};
      const donations = {};
      for (const appt of appointments) {
        if (appt.payment_status !== 'paid') continue;
        const currency = appt.currency || 'NGN';
        totals[currency] = (totals[currency] || 0) + (appt.total_minor || 0);
        commissions[currency] = (commissions[currency] || 0) + (appt.platform_share_minor || 0);
        donations[currency] = (donations[currency] || 0) + (appt.donation_minor || 0);
      }
      res.json({
        stats: {
          hospitals: hospitals.length,
          verifiedHospitals: hospitals.filter((h) => h.verified).length,
          doctors: doctors.length,
          pendingDoctors: doctors.filter((d) => d.status === 'pending').length,
          approvedDoctors: doctors.filter((d) => d.status === 'approved').length,
          rejectedDoctors: doctors.filter((d) => d.status === 'rejected').length,
          appointments: appointments.length,
          openReports: reports.filter((r) => r.status === 'open' || r.status === 'reviewing').length,
          activeCauses: causes.filter((c) => c.active).length,
          payments: totals,
          commissions,
          donations,
        },
      });
    }),
  );

  app.get(
    '/api/admin/doctors',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const status = req.query?.status ? String(req.query.status) : undefined;
      if (status && !['pending', 'approved', 'rejected'].includes(status)) {
        throw new HttpError(400, 'Invalid doctor status filter.');
      }
      const rows = (await repository.listDoctors(status ? { status } : {})).filter(
        (row) => !isDemoRow(row),
      );
      const hospitalCache = new Map();
      const out = [];
      for (const row of rows) {
        let hospital = null;
        if (row.hospital_id) {
          if (!hospitalCache.has(row.hospital_id)) {
            hospitalCache.set(row.hospital_id, await repository.getHospitalById(row.hospital_id));
          }
          hospital = hospitalCache.get(row.hospital_id);
        }
        out.push({
          ...serializeDoctorPrivate(row),
          hospitalName: hospital?.name || null,
        });
      }
      res.json(out);
    }),
  );

  app.get(
    '/api/admin/doctors/:id/credential',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const doctorId = validateId(req.params.id, 'doctor id');
      const doctor = await repository.getDoctorProfile(doctorId);
      if (isDemoRow(doctor)) throw new HttpError(404, 'Doctor not found.');
      if (!doctor?.credential_id) throw new HttpError(404, 'No credential uploaded for this doctor.');
      const credential = await repository.getCredentialById(doctor.credential_id);
      if (!credential) throw new HttpError(404, 'Credential not found.');
      const crypto = requireCipher();
      const encrypted = await repository.downloadCredentialFile(credential.storage_path);
      const decrypted = crypto.decryptBuffer(encrypted);
      await recordAudit(req, 'doctor.credential_downloaded', 'doctor', doctorId, {
        fileName: credential.file_name || '',
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${credential.file_name || 'credential.pdf'}"`);
      res.setHeader('Content-Length', String(decrypted.length));
      res.send(decrypted);
    }),
  );

  app.patch(
    '/api/admin/doctors/:id/status',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const doctorId = validateId(req.params.id, 'doctor id');
      const { status, reason } = validateDoctorStatus(req.body);
      const doctor = await repository.getDoctorProfile(doctorId);
      if (!doctor || isDemoRow(doctor)) throw new HttpError(404, 'Doctor not found.');
      if (status === 'approved' && !doctor.credential_id) {
        throw new HttpError(400, 'A credential PDF must be uploaded before approval.');
      }
      const updated = await repository.updateDoctorProfile(doctorId, {
        status,
        rejection_reason: status === 'rejected' ? reason : '',
        reviewed_at: nowIso(),
        reviewed_by: req.profile.user_id,
      });
      await recordAudit(req, `doctor.${status}`, 'doctor', doctorId, {
        previousStatus: doctor.status,
        reason: status === 'rejected' ? reason : undefined,
      });
      await notify(
        [doctorId],
        null,
        'verification',
        status === 'approved' ? 'Credentials approved' : 'Credentials need attention',
        status === 'approved'
          ? 'Your doctor account is approved and can now be listed.'
          : `Your credentials were rejected: ${reason}`,
      );
      res.json({ doctor: serializeDoctorPrivate(updated) });
    }),
  );

  app.get(
    '/api/admin/causes',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const rows = await repository.listAllCauses();
      res.json(rows.map(serializeCause));
    }),
  );

  app.post(
    '/api/admin/causes',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const payload = validateCause(req.body);
      const existing = await repository.listAllCauses();
      const activeCount = existing.filter((c) => c.active).length;
      if (payload.active !== false && activeCount >= MAX_DONATION_CAUSES) {
        throw new HttpError(400, `You can have at most ${MAX_DONATION_CAUSES} active donation causes.`);
      }
      const row = await repository.createCause({
        ...payload,
        active: payload.active ?? true,
        created_at: nowIso(),
        updated_at: nowIso(),
      });
      await recordAudit(req, 'cause.created', 'donation_cause', row.id, { name: row.name });
      res.status(201).json(serializeCause(row));
    }),
  );

  app.patch(
    '/api/admin/causes/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'cause id');
      const patch = validateCauseUpdate(req.body);
      const existing = await repository.getCauseById(id);
      if (!existing) throw new HttpError(404, 'Donation cause not found.');
      if (patch.active === true && !existing.active) {
        const all = await repository.listAllCauses();
        if (all.filter((c) => c.active).length >= MAX_DONATION_CAUSES) {
          throw new HttpError(400, `You can have at most ${MAX_DONATION_CAUSES} active donation causes.`);
        }
      }
      const row = await repository.updateCause(id, { ...patch, updated_at: nowIso() });
      await recordAudit(req, 'cause.updated', 'donation_cause', id, patch);
      res.json(serializeCause(row));
    }),
  );

  app.delete(
    '/api/admin/causes/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'cause id');
      const existing = await repository.getCauseById(id);
      if (!existing) throw new HttpError(404, 'Donation cause not found.');
      await repository.deleteCause(id);
      await recordAudit(req, 'cause.deleted', 'donation_cause', id, { name: existing.name });
      res.status(204).end();
    }),
  );

  app.get(
    '/api/admin/reports',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const rows = (await repository.listAllReports()).filter((row) => !isDemoRow(row));
      const out = [];
      for (const row of rows) {
        const reporter = await repository.getProfile(row.reporter_id);
        out.push(
          serializeReport(row, {
            reporterName: reporter?.full_name || '',
            reporterEmail: reporter?.email || '',
            reporterRole: reporter?.role || '',
          }),
        );
      }
      res.json(out);
    }),
  );

  app.patch(
    '/api/admin/reports/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = validateId(req.params.id, 'report id');
      const { status, resolutionNote } = validateReportUpdate(req.body);
      const existing = await repository.getReportById(id);
      if (!existing || isDemoRow(existing)) throw new HttpError(404, 'Report not found.');
      const row = await repository.updateReport(id, {
        status,
        resolution_note: resolutionNote,
        resolved_by: ['resolved', 'dismissed'].includes(status) ? req.profile.user_id : null,
        resolved_at: ['resolved', 'dismissed'].includes(status) ? nowIso() : null,
        updated_at: nowIso(),
      });
      await recordAudit(req, `report.${status}`, 'report', id, { resolutionNote });
      res.json(serializeReport(row));
    }),
  );

  app.get(
    '/api/admin/audit-log',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const rows = await repository.listAuditLogs(250);
      res.json(
        rows.map((row) => ({
          id: String(row.id),
          actorUserId: row.actor_user_id,
          actorEmail: row.actor_email || '',
          action: row.action,
          entityType: row.entity_type,
          entityId: row.entity_id,
          details: row.details || {},
          createdAt: row.created_at,
        })),
      );
    }),
  );
}
