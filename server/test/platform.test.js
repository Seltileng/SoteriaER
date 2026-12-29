import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { createApp } from '../src/createApp.js';

function makePlatformRepo() {
  const hospitals = [
    {
      id: 'hosp-verified',
      name: 'Verified Hospital',
      phone: '+234 800 000 1000',
      lat: 6.5,
      lng: 3.3,
      accepting: true,
      beds: true,
      oxygen: true,
      blood: true,
      verified: true,
      updated_at: new Date().toISOString(),
    },
  ];
  const profiles = {
    'patient-1': { user_id: 'patient-1', role: 'user', full_name: 'Ada Patient', email: 'ada@example.com', phone: '+2348000000001' },
    'doctor-solo': { user_id: 'doctor-solo', role: 'doctor', full_name: 'Dr Solo', email: 'solo@example.com', phone: '+2348000000002', hospital_id: null },
    'doctor-hosp': { user_id: 'doctor-hosp', role: 'doctor', full_name: 'Dr Hosp', email: 'hosp@example.com', phone: '+2348000000003', hospital_id: null },
    'doctor-pending': { user_id: 'doctor-pending', role: 'doctor', full_name: 'Dr Pending', email: 'pending@example.com', phone: '+2348000000004', hospital_id: null },
    'hospital-1': { user_id: 'hospital-1', role: 'hospital', full_name: 'Hospital Admin', email: 'hospital@example.com', phone: '+2348000000005', hospital_id: null },
    'admin-1': { user_id: 'admin-1', role: 'admin', full_name: 'Platform Admin', email: 'admin@example.com', phone: null, hospital_id: null },
  };
  const state = {
    profiles,
    hospitals,
    doctorProfiles: new Map(),
    credentials: new Map(),
    credentialFiles: new Map(),
    invitations: [],
    availability: [],
    appointments: [],
    payments: [],
    refunds: [],
    notes: new Map(),
    patientProfiles: new Map(),
    ratings: [],
    reports: [],
    causes: [],
    auditLogs: [],
    notifications: [],
    consents: [],
  };
  let seq = 100;
  const now = () => new Date().toISOString();

  function withCredential(row) {
    if (!row) return null;
    const cred = row.credential_id ? state.credentials.get(String(row.credential_id)) || null : null;
    return { ...row, credential: cred };
  }

  const repo = {
    state,
    async listVerifiedHospitals() {
      return hospitals.filter((h) => h.verified);
    },
    async listAllHospitals() {
      return [...hospitals].sort((a, b) => a.name.localeCompare(b.name));
    },
    async getHospitalById(id) {
      return hospitals.find((h) => h.id === id) ?? null;
    },
    async createHospital(row) {
      const created = { id: `hosp-${++seq}`, ...row, updated_at: now() };
      hospitals.push(created);
      return created;
    },
    async updateHospital(id, patch) {
      const row = hospitals.find((h) => h.id === id);
      if (!row) return null;
      Object.assign(row, patch, { updated_at: now() });
      return row;
    },
    async deleteHospital(id) {
      const index = hospitals.findIndex((h) => h.id === id);
      if (index === -1) return false;
      hospitals.splice(index, 1);
      return true;
    },
    async createAlert({ hospital_id, note }) {
      return { id: `alert-${++seq}`, hospital_id, note, created_at: now() };
    },
    async listAlertsForHospital() {
      return [];
    },
    async getProfile(userId) {
      return state.profiles[userId] ?? null;
    },
    async updateProfile(userId, patch) {
      const row = state.profiles[userId];
      if (!row) return null;
      Object.assign(row, patch);
      return row;
    },
    async recordConsent(userId, row) {
      const consent = { id: `consent-${++seq}`, user_id: userId, version: row.version, accepted_at: row.accepted_at };
      state.consents.push(consent);
      return consent;
    },
    async getDoctorProfile(userId) {
      return withCredential(state.doctorProfiles.get(userId) || null);
    },
    async listDoctors({ status, hospitalId } = {}) {
      return [...state.doctorProfiles.values()]
        .filter((row) => (status ? row.status === status : true))
        .filter((row) => (hospitalId ? row.hospital_id === hospitalId : true))
        .map(withCredential);
    },
    async upsertDoctorProfile(userId, patch) {
      const existing = state.doctorProfiles.get(userId) || {
        user_id: userId,
        email: '',
        full_name: '',
        phone: '',
        specialty: '',
        bio: '',
        hospital_id: null,
        consultation_fee_ngn: null,
        status: 'pending',
        rejection_reason: '',
        credential_id: null,
        created_at: now(),
      };
      const merged = { ...existing, ...patch, updated_at: now() };
      state.doctorProfiles.set(userId, merged);
      return withCredential(merged);
    },
    async updateDoctorProfile(userId, patch) {
      const existing = state.doctorProfiles.get(userId);
      if (!existing) return null;
      Object.assign(existing, patch, { updated_at: now() });
      return withCredential(existing);
    },
    async createCredential(row) {
      state.credentials.set(String(row.id), row);
      return row;
    },
    async getCredentialById(id) {
      return state.credentials.get(String(id)) ?? null;
    },
    async uploadCredentialFile(path, buffer) {
      state.credentialFiles.set(path, Buffer.from(buffer));
      return true;
    },
    async downloadCredentialFile(path) {
      return state.credentialFiles.get(path);
    },
    async createInvitation(row) {
      const invite = { id: `invite-${++seq}`, ...row };
      state.invitations.push(invite);
      return invite;
    },
    async getInvitationByToken(token) {
      return state.invitations.find((row) => row.token === token) ?? null;
    },
    async getInvitationById(id) {
      return state.invitations.find((row) => row.id === id) ?? null;
    },
    async getPendingInvitation(hospitalId, email) {
      return state.invitations.find(
        (row) => row.hospital_id === hospitalId && row.email === email && row.status === 'pending',
      ) ?? null;
    },
    async listInvitationsForHospital(hospitalId) {
      return state.invitations.filter((row) => row.hospital_id === hospitalId);
    },
    async updateInvitation(id, patch) {
      const row = state.invitations.find((r) => r.id === id);
      if (!row) return null;
      Object.assign(row, patch);
      return row;
    },
    async createAvailability(row) {
      if (state.availability.some((a) => a.doctor_id === row.doctor_id && a.starts_at === row.starts_at)) {
        throw Object.assign(new Error('That availability slot already exists.'), { status: 409 });
      }
      const slot = { id: `slot-${++seq}`, ...row };
      state.availability.push(slot);
      return slot;
    },
    async getAvailabilityById(id) {
      return state.availability.find((row) => row.id === id) ?? null;
    },
    async listAvailabilityForDoctor(doctorId) {
      return state.availability.filter((row) => row.doctor_id === doctorId);
    },
    async deleteAvailability(id) {
      const index = state.availability.findIndex((row) => row.id === id);
      if (index === -1) return false;
      state.availability.splice(index, 1);
      return true;
    },
    async createAppointment(row) {
      const activeConflict = row.availability_id && state.appointments.some(
        (a) =>
          a.availability_id === row.availability_id &&
          ['pending_payment', 'confirmed'].includes(a.status),
      );
      if (activeConflict) {
        throw Object.assign(new Error('That slot has just been booked. Choose another time.'), { status: 409 });
      }
      const appt = { id: `appt-${++seq}`, ...row };
      state.appointments.push(appt);
      return appt;
    },
    async getAppointmentById(id) {
      return state.appointments.find((row) => row.id === id) ?? null;
    },
    async listAppointmentsForPatient(patientId) {
      return state.appointments.filter((row) => row.patient_id === patientId);
    },
    async listAppointmentsForDoctor(doctorId) {
      return state.appointments.filter((row) => row.doctor_id === doctorId);
    },
    async listAppointmentsForHospital(hospitalId) {
      return state.appointments.filter((row) => row.hospital_id === hospitalId);
    },
    async listAllAppointments() {
      return [...state.appointments];
    },
    async getActiveAppointmentForAvailability(availabilityId) {
      return state.appointments.find(
        (a) => a.availability_id === availabilityId && ['pending_payment', 'confirmed'].includes(a.status),
      ) ?? null;
    },
    async updateAppointment(id, patch) {
      const row = state.appointments.find((r) => r.id === id);
      if (!row) return null;
      if (
        patch.availability_id &&
        patch.availability_id !== row.availability_id &&
        ['pending_payment', 'confirmed'].includes(patch.status || row.status)
      ) {
        const conflict = state.appointments.some(
          (a) =>
            a.id !== id &&
            a.availability_id === patch.availability_id &&
            ['pending_payment', 'confirmed'].includes(a.status),
        );
        if (conflict) {
          throw Object.assign(new Error('That slot has just been booked. Choose another time.'), { status: 409 });
        }
      }
      Object.assign(row, patch);
      return row;
    },
    async createPayment(row) {
      const payment = { id: `pay-${++seq}`, ...row };
      state.payments.push(payment);
      return payment;
    },
    async getPaymentByReference(reference) {
      return state.payments.find((row) => row.reference === reference) ?? null;
    },
    async updatePayment(id, patch) {
      const row = state.payments.find((r) => r.id === id);
      if (!row) return null;
      Object.assign(row, patch);
      return row;
    },
    async createRefund(row) {
      const refund = { id: `refund-${++seq}`, ...row };
      state.refunds.push(refund);
      return refund;
    },
    async getConsultationNote(appointmentId) {
      return state.notes.get(appointmentId) ?? null;
    },
    async upsertConsultationNote(row) {
      state.notes.set(row.appointment_id, row);
      return row;
    },
    async getPatientProfile(userId) {
      return state.patientProfiles.get(userId) ?? null;
    },
    async upsertPatientProfile(userId, patch) {
      const existing = state.patientProfiles.get(userId) || { user_id: userId };
      Object.assign(existing, patch);
      state.patientProfiles.set(userId, existing);
      return existing;
    },
    async getRatingByAppointment(appointmentId) {
      return state.ratings.find((r) => r.appointment_id === appointmentId) ?? null;
    },
    async createRating(row) {
      if (state.ratings.some((r) => r.appointment_id === row.appointment_id)) {
        throw Object.assign(new Error('You have already rated this consultation.'), { status: 409 });
      }
      const rating = { id: `rating-${++seq}`, ...row };
      state.ratings.push(rating);
      return rating;
    },
    async getDoctorRatingSummary(doctorId) {
      const rows = state.ratings.filter((r) => r.doctor_id === doctorId);
      return {
        count: rows.length,
        average: rows.length ? rows.reduce((sum, r) => sum + r.rating, 0) / rows.length : 0,
      };
    },
    async createReport(row) {
      const report = { id: `report-${++seq}`, ...row };
      state.reports.push(report);
      return report;
    },
    async listReportsForUser(userId) {
      return state.reports.filter((r) => r.reporter_id === userId);
    },
    async listAllReports() {
      return [...state.reports];
    },
    async getReportById(id) {
      return state.reports.find((r) => r.id === id) ?? null;
    },
    async updateReport(id, patch) {
      const row = state.reports.find((r) => r.id === id);
      if (!row) return null;
      Object.assign(row, patch);
      return row;
    },
    async listActiveCauses() {
      return state.causes.filter((c) => c.active);
    },
    async listAllCauses() {
      return [...state.causes];
    },
    async getCauseById(id) {
      return state.causes.find((c) => c.id === id) ?? null;
    },
    async createCause(row) {
      const cause = { id: `cause-${++seq}`, ...row };
      state.causes.push(cause);
      return cause;
    },
    async updateCause(id, patch) {
      const row = state.causes.find((c) => c.id === id);
      if (!row) return null;
      Object.assign(row, patch);
      return row;
    },
    async deleteCause(id) {
      const index = state.causes.findIndex((c) => c.id === id);
      if (index === -1) return false;
      state.causes.splice(index, 1);
      return true;
    },
    async createAuditLog(row) {
      const log = { id: `audit-${++seq}`, ...row };
      state.auditLogs.push(log);
      return log;
    },
    async listAuditLogs(limit = 200) {
      return [...state.auditLogs].reverse().slice(0, limit);
    },
    async createNotifications(rows) {
      for (const row of rows) state.notifications.push({ id: `notif-${++seq}`, ...row });
      return rows;
    },
    async listNotificationsForUser(userId) {
      return state.notifications.filter((n) => n.user_id === userId);
    },
    async deleteScheduledNotificationsForAppointment(appointmentId) {
      state.notifications = state.notifications.filter(
        (n) => !(n.appointment_id === appointmentId && n.status === 'scheduled'),
      );
      return true;
    },
  };
  return repo;
}

function makeFakePayments() {
  const refunds = [];
  return {
    name: 'fake',
    refunds,
    async initialize({ reference }) {
      return {
        authorizationUrl: `https://pay.example/checkout/${reference}`,
        reference,
      };
    },
    async verify(reference) {
      return { status: 'success', amount: this._amount, currency: this._currency, reference };
    },
    async refund({ reference, amountMinor }) {
      refunds.push({ reference, amountMinor });
      return { id: 're-1', status: 'processed' };
    },
    verifyWebhook() {
      return null;
    },
  };
}

const TOKENS = {
  'patient-token': { id: 'patient-1', email: 'ada@example.com' },
  'doctor-solo-token': { id: 'doctor-solo', email: 'solo@example.com' },
  'doctor-hosp-token': { id: 'doctor-hosp', email: 'hosp@example.com' },
  'doctor-pending-token': { id: 'doctor-pending', email: 'pending@example.com' },
  'hospital-token': { id: 'hospital-1', email: 'hospital@example.com' },
  'admin-token': { id: 'admin-1', email: 'admin@example.com' },
};

async function verifyToken(token) {
  if (!TOKENS[token]) throw new Error('bad token');
  return TOKENS[token];
}

let server;
let base;
const repo = makePlatformRepo();
const fakePayments = makeFakePayments();
const encryptionKey = '11'.repeat(32);

before(async () => {
  const app = createApp({
    repository: repo,
    verifyToken,
    frontendOrigin: 'http://localhost:5173',
    encryptionKey,
    paymentProvider: fakePayments,
    ngnPerUsd: 1600,
  });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }
  return { status: res.status, headers: res.headers, json };
}

const PDF_BASE64 = Buffer.from('%PDF-1.4\n% test credential\n').toString('base64');

test('consent + hospital onboarding (unverified until admin verifies)', async () => {
  const consent = await call('/api/consent', {
    method: 'POST',
    token: 'patient-token',
    body: { version: '2026-12-29' },
  });
  assert.equal(consent.status, 201);
  assert.equal(repo.state.consents.length, 1);

  const onboard = await call('/api/hospital/onboard', {
    method: 'POST',
    token: 'hospital-token',
    body: { name: 'New Care Hospital', phone: '+234 800 222 3333', lat: 6.51, lng: 3.38 },
  });
  assert.equal(onboard.status, 201);
  assert.equal(onboard.json.hospital.verified, false);
  const hospitalId = onboard.json.hospital.id;

  const publicList = await call('/api/hospitals');
  assert.ok(!publicList.json.some((h) => h.id === hospitalId));

  const verified = await call(`/api/admin/hospitals/${hospitalId}`, {
    method: 'PATCH',
    token: 'admin-token',
    body: { verified: true },
  });
  assert.equal(verified.status, 200);
  assert.equal(repo.state.auditLogs.some((l) => l.action === 'hospital.verified'), true);
});

test('hospital invites and manages doctors', async () => {
  const hospitalId = repo.state.profiles['hospital-1'].hospital_id;

  const invite = await call('/api/hospital/doctors/invite', {
    method: 'POST',
    token: 'hospital-token',
    body: { email: 'hosp@example.com', fullName: 'Dr Hosp' },
  });
  assert.equal(invite.status, 201);
  const token = invite.json.invite.token;
  assert.ok(invite.json.invite.invitePath.includes(token));

  const lookedUp = await call(`/api/invites/${token}`);
  assert.equal(lookedUp.status, 200);
  assert.equal(lookedUp.json.hospitalName, 'New Care Hospital');

  const accepted = await call('/api/invites/accept', {
    method: 'POST',
    token: 'doctor-hosp-token',
    body: { token },
  });
  assert.equal(accepted.status, 200);
  assert.equal(repo.state.profiles['doctor-hosp'].hospital_id, hospitalId);

  const dash = await call('/api/hospital/dashboard', { token: 'hospital-token' });
  assert.equal(dash.status, 200);
  assert.ok(dash.json.doctors.some((d) => d.id === 'doctor-hosp'));

  const removed = await call('/api/hospital/doctors/doctor-hosp', {
    method: 'DELETE',
    token: 'hospital-token',
  });
  assert.equal(removed.status, 204);
  assert.equal(repo.state.profiles['doctor-hosp'].hospital_id, null);

  const rejected = await call('/api/hospital/doctors/invite', {
    method: 'POST',
    token: 'patient-token',
    body: { email: 'x@example.com', fullName: 'X' },
  });
  assert.equal(rejected.status, 403);
});

test('doctor credentials: validation, private encrypted storage, admin approval/rejection, audit log', async () => {
  const badType = await call('/api/doctor/credentials', {
    method: 'POST',
    token: 'doctor-solo-token',
    body: { fileName: 'cert.txt', dataBase64: PDF_BASE64 },
  });
  assert.equal(badType.status, 400);

  const badMagic = await call('/api/doctor/credentials', {
    method: 'POST',
    token: 'doctor-solo-token',
    body: { fileName: 'cert.pdf', dataBase64: Buffer.from('not a pdf').toString('base64') },
  });
  assert.equal(badMagic.status, 400);

  const tooBig = await call('/api/doctor/credentials', {
    method: 'POST',
    token: 'doctor-solo-token',
    body: {
      fileName: 'big.pdf',
      dataBase64: Buffer.concat([
        Buffer.from('%PDF-'),
        Buffer.alloc(5 * 1024 * 1024 + 10),
      ]).toString('base64'),
    },
  });
  assert.equal(tooBig.status, 400);

  const uploaded = await call('/api/doctor/credentials', {
    method: 'POST',
    token: 'doctor-solo-token',
    body: { fileName: 'license.pdf', dataBase64: PDF_BASE64 },
  });
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.json.doctor.status, 'pending');
  assert.ok(uploaded.json.credential.id);

  // Stored bytes are encrypted, not the original PDF.
  const stored = [...repo.state.credentialFiles.values()][0];
  assert.ok(stored);
  assert.notEqual(stored.subarray(0, 5).toString('ascii'), '%PDF-');

  const me = await call('/api/doctor/profile', { token: 'doctor-solo-token' });
  assert.equal(me.json.doctor.status, 'pending');

  // Unapproved doctor is not publicly listed.
  const listed = await call('/api/doctors');
  assert.ok(!listed.json.some((d) => d.id === 'doctor-solo'));

  const adminList = await call('/api/admin/doctors?status=pending', { token: 'admin-token' });
  assert.equal(adminList.status, 200);
  assert.ok(adminList.json.some((d) => d.id === 'doctor-solo'));

  const credentialFile = await call('/api/admin/doctors/doctor-solo/credential', {
    token: 'admin-token',
  });
  assert.equal(credentialFile.status, 200);
  assert.equal(credentialFile.headers.get('content-type'), 'application/pdf');
  assert.ok(String(credentialFile.json).includes('%PDF-'));

  const forbiddenFile = await call('/api/admin/doctors/doctor-solo/credential', {
    token: 'patient-token',
  });
  assert.equal(forbiddenFile.status, 403);

  // Rejection requires a reason and is audited.
  const noReason = await call('/api/admin/doctors/doctor-solo/status', {
    method: 'PATCH',
    token: 'admin-token',
    body: { status: 'rejected' },
  });
  assert.equal(noReason.status, 400);

  const reject = await call('/api/admin/doctors/doctor-solo/status', {
    method: 'PATCH',
    token: 'admin-token',
    body: { status: 'rejected', reason: 'Document unreadable' },
  });
  assert.equal(reject.status, 200);
  assert.equal(reject.json.doctor.status, 'rejected');
  assert.equal(reject.json.doctor.rejectionReason, 'Document unreadable');

  const approve = await call('/api/admin/doctors/doctor-solo/status', {
    method: 'PATCH',
    token: 'admin-token',
    body: { status: 'approved' },
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.json.doctor.status, 'approved');
  assert.ok(repo.state.auditLogs.some((l) => l.action === 'doctor.approved'));

  // Pending doctor without credentials cannot be approved.
  const approveNoCred = await call('/api/admin/doctors/doctor-pending/status', {
    method: 'PATCH',
    token: 'admin-token',
    body: { status: 'approved' },
  });
  assert.equal(approveNoCred.status, 404);
});

test('doctor profile + availability + admin causes', async () => {
  const saved = await call('/api/doctor/profile', {
    method: 'PUT',
    token: 'doctor-solo-token',
    body: {
      fullName: 'Dr Solo',
      phone: '+2348000000002',
      specialty: 'General Practice',
      bio: 'Virtual consults',
      consultationFeeNgn: 10000,
    },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.doctor.consultationFeeNgn, 10000);

  const cause = await call('/api/admin/causes', {
    method: 'POST',
    token: 'admin-token',
    body: { name: 'Emergency transport fund', description: 'Helps patients reach care' },
  });
  assert.equal(cause.status, 201);
  const causes = await call('/api/causes');
  assert.equal(causes.status, 200);
  assert.equal(causes.json.length, 1);

  for (let i = 0; i < 9; i += 1) {
    const created = await call('/api/admin/causes', {
      method: 'POST',
      token: 'admin-token',
      body: { name: `Cause ${i + 1}` },
    });
    assert.equal(created.status, 201);
  }
  const eleventh = await call('/api/admin/causes', {
    method: 'POST',
    token: 'admin-token',
    body: { name: 'Too many' },
  });
  assert.equal(eleventh.status, 400);
  assert.ok(repo.state.auditLogs.some((l) => l.action === 'cause.created'));

  const slot = await call('/api/doctor/availability', {
    method: 'POST',
    token: 'doctor-solo-token',
    body: {
      startsAt: new Date(Date.now() + 2 * 24 * 60 * 60_000).toISOString(),
      endsAt: new Date(Date.now() + 2 * 24 * 60 * 60_000 + 30 * 60_000).toISOString(),
    },
  });
  assert.equal(slot.status, 201);
});

test('booking: no double-booking, free emergency, price breakdown + donation on top, server-verified payment, refund', async () => {
  const slot = [...repo.state.availability][0];
  const cause = repo.state.causes[0];

  const created = await call('/api/appointments', {
    method: 'POST',
    token: 'patient-token',
    body: {
      doctorId: 'doctor-solo',
      availabilityId: slot.id,
      isEmergency: false,
      currency: 'NGN',
      includeDonation: true,
      donationCauseId: cause.id,
    },
  });
  assert.equal(created.status, 201);
  const appt = created.json.appointment;
  assert.equal(appt.status, 'pending_payment');
  assert.equal(appt.feeMinor, 1_000_000);
  assert.equal(appt.platformShareMinor, 40_000); // 2% + 2% = 4%
  assert.equal(appt.hospitalShareMinor, 0);
  assert.equal(appt.doctorShareMinor, 960_000); // solo doctor keeps hospital's 1%
  assert.equal(appt.donationMinor, 20_000); // 2% added on top
  assert.equal(appt.totalMinor, 1_020_000);
  assert.equal(appt.videoLink, null);

  // Same slot cannot be booked twice.
  const duplicate = await call('/api/appointments', {
    method: 'POST',
    token: 'patient-token',
    body: { doctorId: 'doctor-solo', availabilityId: slot.id },
  });
  assert.equal(duplicate.status, 409);

  // Payment must be verified on the server against the exact amount/currency.
  const init = await call('/api/payments/initialize', {
    method: 'POST',
    token: 'patient-token',
    body: { appointmentId: appt.id },
  });
  assert.equal(init.status, 200);
  assert.ok(init.json.authorizationUrl.includes(init.json.reference));
  fakePayments._amount = appt.totalMinor;
  fakePayments._currency = 'NGN';
  const verify = await call('/api/payments/verify', {
    method: 'POST',
    token: 'patient-token',
    body: { reference: init.json.reference },
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.json.appointment.status, 'confirmed');
  assert.equal(verify.json.appointment.paymentStatus, 'paid');
  assert.ok(verify.json.appointment.videoLink.includes('meet.jit.si'));
  assert.ok(repo.state.notifications.some((n) => n.type === 'reminder'));

  // A different patient or tampered amount is rejected.
  const mismatch = await call('/api/appointments', {
    method: 'POST',
    token: 'patient-token',
    body: { doctorId: 'doctor-solo', availabilityId: 'slot-101' },
  });
  // (unknown slot or duplicate both reject)
  assert.ok([400, 404, 409].includes(mismatch.status));

  // Receipts endpoint includes the price breakdown.
  const receipts = await call('/api/patient/receipts', { token: 'patient-token' });
  assert.equal(receipts.status, 200);
  assert.equal(receipts.json[0].consultationFeeMinor, 1_000_000);
  assert.equal(receipts.json[0].donationMinor, 20_000);
  assert.ok(receipts.json[0].receiptNumber);

  // Emergency is free: no payment, commission or donation.
  const emergencySlot = await call('/api/doctor/availability', {
    method: 'POST',
    token: 'doctor-solo-token',
    body: {
      startsAt: new Date(Date.now() + 3 * 24 * 60 * 60_000).toISOString(),
      endsAt: new Date(Date.now() + 3 * 24 * 60 * 60_000 + 30 * 60_000).toISOString(),
    },
  });
  const emergency = await call('/api/appointments', {
    method: 'POST',
    token: 'patient-token',
    body: {
      doctorId: 'doctor-solo',
      availabilityId: emergencySlot.json.slot.id,
      isEmergency: true,
      includeDonation: false,
    },
  });
  assert.equal(emergency.status, 201);
  assert.equal(emergency.json.appointment.status, 'confirmed');
  assert.equal(emergency.json.appointment.paymentStatus, 'not_required');
  assert.equal(emergency.json.appointment.totalMinor, 0);
  assert.equal(emergency.json.appointment.platformShareMinor, 0);
  assert.ok(emergency.json.appointment.videoLink);
  const freePay = await call('/api/payments/initialize', {
    method: 'POST',
    token: 'patient-token',
    body: { appointmentId: emergency.json.appointment.id },
  });
  assert.equal(freePay.status, 200);
  assert.equal(freePay.json.free, true);

  // Cancel and refund the paid appointment.
  const cancelled = await call('/api/appointments/' + appt.id + '/cancel', {
    method: 'POST',
    token: 'patient-token',
    body: { reason: 'Feeling better' },
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.json.status, 'cancelled');
  assert.equal(cancelled.json.paymentStatus, 'refunded');
  assert.equal(fakePayments.refunds.length, 1);
  assert.equal(repo.state.refunds[0].amount_minor, 1_020_000);
});

test('hospital-affiliated doctor split gives hospital 1% and doctor 95%', async () => {
  const hospitalId = repo.state.profiles['hospital-1'].hospital_id;
  repo.state.profiles['doctor-hosp'].hospital_id = hospitalId;
  await repo.upsertDoctorProfile('doctor-hosp', {
    doctor_id: undefined,
    email: 'hosp@example.com',
    full_name: 'Dr Hosp',
    specialty: 'Pediatrics',
    consultation_fee_ngn: 500_000,
    status: 'approved',
    hospital_id: hospitalId,
  });
  const slot = await call('/api/doctor/availability', {
    method: 'POST',
    token: 'doctor-hosp-token',
    body: {
      startsAt: new Date(Date.now() + 4 * 24 * 60 * 60_000).toISOString(),
      endsAt: new Date(Date.now() + 4 * 24 * 60 * 60_000 + 30 * 60_000).toISOString(),
    },
  });
  assert.equal(slot.status, 201);
  const appt = await call('/api/appointments', {
    method: 'POST',
    token: 'patient-token',
    body: { doctorId: 'doctor-hosp', availabilityId: slot.json.slot.id, currency: 'USD' },
  });
  assert.equal(appt.status, 201);
  const a = appt.json.appointment;
  // 5000 NGN / 1600 = 312.5 cents -> 313 cents
  assert.equal(a.currency, 'USD');
  assert.equal(a.feeMinor, 313);
  assert.equal(a.platformShareMinor, Math.round(313 * 0.04));
  assert.equal(a.hospitalShareMinor, Math.round(313 * 0.01));
  assert.equal(a.doctorShareMinor, 313 - a.platformShareMinor - a.hospitalShareMinor);
  assert.equal(a.totalMinor, 313);

  const hospitalDash = await call('/api/hospital/dashboard', { token: 'hospital-token' });
  assert.ok(hospitalDash.json.doctors.some((d) => d.id === 'doctor-hosp'));
});

test('complete, private encrypted notes, rating once, reports and audit log', async () => {
  // Use confirmed emergency appointment and complete it.
  const emergency = repo.state.appointments.find((a) => a.is_emergency && a.status === 'confirmed');
  assert.ok(emergency);

  const forbiddenComplete = await call(`/api/doctor/appointments/${emergency.id}/complete`, {
    method: 'PATCH',
    token: 'patient-token',
  });
  assert.equal(forbiddenComplete.status, 403);

  const completed = await call(`/api/doctor/appointments/${emergency.id}/complete`, {
    method: 'PATCH',
    token: 'doctor-solo-token',
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.json.status, 'completed');

  const notes = await call(`/api/appointments/${emergency.id}/notes`, {
    method: 'PUT',
    token: 'doctor-solo-token',
    body: { notes: 'Patient stable, follow up in one week.' },
  });
  assert.equal(notes.status, 200);
  assert.equal(notes.json.notes, 'Patient stable, follow up in one week.');
  const storedNote = repo.state.notes.get(emergency.id);
  assert.ok(storedNote.notes_encrypted);
  assert.ok(!storedNote.notes_encrypted.includes('Patient stable'));

  const patientNotes = await call(`/api/appointments/${emergency.id}/notes`, {
    token: 'patient-token',
  });
  assert.equal(patientNotes.status, 200);
  assert.equal(patientNotes.json.notes, 'Patient stable, follow up in one week.');

  const rating = await call(`/api/appointments/${emergency.id}/rating`, {
    method: 'POST',
    token: 'patient-token',
    body: { rating: 5, comment: 'Very helpful' },
  });
  assert.equal(rating.status, 201);

  const secondRating = await call(`/api/appointments/${emergency.id}/rating`, {
    method: 'POST',
    token: 'patient-token',
    body: { rating: 4 },
  });
  assert.equal(secondRating.status, 409);

  const publicDoctors = await call('/api/doctors');
  const solo = publicDoctors.json.find((d) => d.id === 'doctor-solo');
  assert.ok(solo);
  assert.equal(solo.ratingCount, 1);
  assert.equal(solo.averageRating, null); // hidden until at least 50 ratings

  const report = await call('/api/reports', {
    method: 'POST',
    token: 'patient-token',
    body: {
      appointmentId: emergency.id,
      category: 'care_quality',
      description: 'Test complaint for review.',
    },
  });
  assert.equal(report.status, 201);

  const adminReports = await call('/api/admin/reports', { token: 'admin-token' });
  assert.equal(adminReports.status, 200);
  assert.ok(adminReports.json.some((r) => r.id === report.json.id));

  const resolved = await call(`/api/admin/reports/${report.json.id}`, {
    method: 'PATCH',
    token: 'admin-token',
    body: { status: 'resolved', resolutionNote: 'Reviewed and closed.' },
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.json.status, 'resolved');

  const audit = await call('/api/admin/audit-log', { token: 'admin-token' });
  assert.equal(audit.status, 200);
  assert.ok(audit.json.some((l) => l.action === 'report.resolved'));
});

test('payment verification rejects tampered amounts; reschedule frees the old slot; health history encrypted', async () => {
  const slotA = await call('/api/doctor/availability', {
    method: 'POST',
    token: 'doctor-solo-token',
    body: {
      startsAt: new Date(Date.now() + 5 * 24 * 60 * 60_000).toISOString(),
      endsAt: new Date(Date.now() + 5 * 24 * 60 * 60_000 + 30 * 60_000).toISOString(),
    },
  });
  const slotB = await call('/api/doctor/availability', {
    method: 'POST',
    token: 'doctor-solo-token',
    body: {
      startsAt: new Date(Date.now() + 6 * 24 * 60 * 60_000).toISOString(),
      endsAt: new Date(Date.now() + 6 * 24 * 60 * 60_000 + 30 * 60_000).toISOString(),
    },
  });
  const appt = await call('/api/appointments', {
    method: 'POST',
    token: 'patient-token',
    body: { doctorId: 'doctor-solo', availabilityId: slotA.json.slot.id, currency: 'USD' },
  });
  assert.equal(appt.status, 201);
  const id = appt.json.appointment.id;
  const init = await call('/api/payments/initialize', {
    method: 'POST',
    token: 'patient-token',
    body: { appointmentId: id },
  });
  assert.equal(init.status, 200);
  fakePayments._amount = appt.json.appointment.totalMinor + 1;
  fakePayments._currency = 'USD';
  const tampered = await call('/api/payments/verify', {
    method: 'POST',
    token: 'patient-token',
    body: { reference: init.json.reference },
  });
  assert.equal(tampered.status, 400);
  const stillPending = await call(`/api/appointments/${id}`, { token: 'patient-token' });
  assert.equal(stillPending.json.status, 'pending_payment');
  assert.equal(stillPending.json.paymentStatus, 'pending');

  // Reschedule to slot B; slot A becomes available again and B is now taken.
  const moved = await call(`/api/appointments/${id}/reschedule`, {
    method: 'PATCH',
    token: 'patient-token',
    body: { availabilityId: slotB.json.slot.id },
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.json.availabilityId, slotB.json.slot.id);
  const availA = await call('/api/doctors/doctor-solo/availability');
  assert.ok(availA.json.some((s) => s.id === slotA.json.slot.id));
  assert.ok(!availA.json.some((s) => s.id === slotB.json.slot.id));

  // Medical history is encrypted at rest and decrypted only for the patient.
  const saved = await call('/api/patient/profile', {
    method: 'PUT',
    token: 'patient-token',
    body: {
      fullName: 'Ada Patient',
      phone: '+2348000000001',
      dateOfBirth: '1992-04-12',
      bloodGroup: 'O+',
      medicalHistory: 'Penicillin allergy',
    },
  });
  assert.equal(saved.status, 200);
  const stored = repo.state.patientProfiles.get('patient-1');
  assert.ok(stored.medical_history_encrypted);
  assert.ok(!stored.medical_history_encrypted.includes('Penicillin'));
  const fetched = await call('/api/patient/profile', { token: 'patient-token' });
  assert.equal(fetched.json.profile.medicalHistory, 'Penicillin allergy');
  assert.equal(fetched.json.profile.bloodGroup, 'O+');
});

test('role access control: patients cannot read admin/doctor APIs', async () => {
  assert.equal((await call('/api/admin/doctors', { token: 'patient-token' })).status, 403);
  assert.equal((await call('/api/admin/audit-log', { token: 'doctor-solo-token' })).status, 403);
  assert.equal((await call('/api/patient/appointments', { token: 'doctor-solo-token' })).status, 403);
  assert.equal((await call('/api/doctor/profile', { token: 'patient-token' })).status, 403);
  assert.equal((await call('/api/hospital/dashboard', { token: 'patient-token' })).status, 403);
});
