import { API_URL } from './config';
import { apiRequest } from './api';

function tokenOrThrow(token) {
  if (!token) throw new Error('Your session has expired. Please sign in again.');
  return token;
}

export function recordConsent(token, version = '2026-12-29') {
  return apiRequest('/api/consent', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: { version },
  });
}

// Public
export function fetchDoctors({ q = '', specialty = '', signal, token = null, demo = false } = {}) {
  const query = new URLSearchParams();
  if (q) query.set('q', q);
  if (specialty) query.set('specialty', specialty);
  if (demo) query.set('demo', '1');
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return apiRequest(`/api/doctors${suffix}`, { signal, token: token || undefined });
}

export function fetchDoctorAvailability(doctorId, { signal, token = null, demo = false } = {}) {
  const suffix = demo ? '?demo=1' : '';
  return apiRequest(`/api/doctors/${encodeURIComponent(doctorId)}/availability${suffix}`, {
    signal,
    token: token || undefined,
  });
}

export function fetchCauses(signal) {
  return apiRequest('/api/causes', { signal });
}

export function fetchInvite(token) {
  return apiRequest(`/api/invites/${encodeURIComponent(token)}`);
}

// Hospital
export function onboardHospital(token, payload) {
  return apiRequest('/api/hospital/onboard', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: payload,
  });
}

export function fetchHospitalDashboard(token, signal) {
  return apiRequest('/api/hospital/dashboard', { token: tokenOrThrow(token), signal });
}

export function inviteHospitalDoctor(token, payload) {
  return apiRequest('/api/hospital/doctors/invite', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: payload,
  });
}

export function revokeHospitalInvite(token, id) {
  return apiRequest(`/api/hospital/invites/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token: tokenOrThrow(token),
  });
}

export function removeHospitalDoctor(token, doctorId) {
  return apiRequest(`/api/hospital/doctors/${encodeURIComponent(doctorId)}`, {
    method: 'DELETE',
    token: tokenOrThrow(token),
  });
}

export function acceptInvite(token, inviteToken) {
  return apiRequest('/api/invites/accept', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: { token: inviteToken },
  });
}

// Doctor
export function fetchDoctorProfile(token) {
  return apiRequest('/api/doctor/profile', { token: tokenOrThrow(token) });
}

export function updateDoctorProfile(token, patch) {
  return apiRequest('/api/doctor/profile', {
    method: 'PUT',
    token: tokenOrThrow(token),
    body: patch,
  });
}

export function uploadDoctorCredential(token, payload) {
  return apiRequest('/api/doctor/credentials', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: payload,
  });
}

export function fetchMyAvailability(token) {
  return apiRequest('/api/doctor/availability', { token: tokenOrThrow(token) });
}

export function addAvailability(token, payload) {
  return apiRequest('/api/doctor/availability', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: payload,
  });
}

export function deleteAvailability(token, id) {
  return apiRequest(`/api/doctor/availability/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token: tokenOrThrow(token),
  });
}

export function fetchDoctorAppointments(token) {
  return apiRequest('/api/doctor/appointments', { token: tokenOrThrow(token) });
}

export function completeDoctorAppointment(token, id) {
  return apiRequest(`/api/doctor/appointments/${encodeURIComponent(id)}/complete`, {
    method: 'PATCH',
    token: tokenOrThrow(token),
  });
}

export function fetchDoctorDashboard(token) {
  return apiRequest('/api/doctor/dashboard', { token: tokenOrThrow(token) });
}

// Appointments shared
export function fetchAppointmentNotes(token, id) {
  return apiRequest(`/api/appointments/${encodeURIComponent(id)}/notes`, {
    token: tokenOrThrow(token),
  });
}

export function saveAppointmentNotes(token, id, notes) {
  return apiRequest(`/api/appointments/${encodeURIComponent(id)}/notes`, {
    method: 'PUT',
    token: tokenOrThrow(token),
    body: { notes },
  });
}

export function rescheduleAppointment(token, id, availabilityId) {
  return apiRequest(`/api/appointments/${encodeURIComponent(id)}/reschedule`, {
    method: 'PATCH',
    token: tokenOrThrow(token),
    body: { availabilityId },
  });
}

export function cancelAppointment(token, id, reason = '') {
  return apiRequest(`/api/appointments/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    token: tokenOrThrow(token),
    body: { reason },
  });
}

export function rateAppointment(token, id, payload) {
  return apiRequest(`/api/appointments/${encodeURIComponent(id)}/rating`, {
    method: 'POST',
    token: tokenOrThrow(token),
    body: payload,
  });
}

// Patient
export function fetchPatientProfile(token) {
  return apiRequest('/api/patient/profile', { token: tokenOrThrow(token) });
}

export function updatePatientProfile(token, patch) {
  return apiRequest('/api/patient/profile', {
    method: 'PUT',
    token: tokenOrThrow(token),
    body: patch,
  });
}

export function fetchPatientDashboard(token) {
  return apiRequest('/api/patient/dashboard', { token: tokenOrThrow(token) });
}

export function fetchPatientReceipts(token) {
  return apiRequest('/api/patient/receipts', { token: tokenOrThrow(token) });
}

export function createAppointment(token, payload) {
  return apiRequest('/api/appointments', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: payload,
  });
}

// Payments
export function initializePayment(token, appointmentId) {
  return apiRequest('/api/payments/initialize', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: { appointmentId },
  });
}

export function verifyPayment(token, reference) {
  return apiRequest('/api/payments/verify', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: { reference },
  });
}

// Reports
export function createReport(token, payload) {
  return apiRequest('/api/reports', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: payload,
  });
}

export function fetchMyReports(token) {
  return apiRequest('/api/reports/mine', { token: tokenOrThrow(token) });
}

// Admin
export function fetchAdminDashboard(token) {
  return apiRequest('/api/admin/dashboard', { token: tokenOrThrow(token) });
}

export function fetchAdminDoctors(token, status) {
  const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiRequest(`/api/admin/doctors${suffix}`, { token: tokenOrThrow(token) });
}

export function reviewAdminDoctor(token, id, payload) {
  return apiRequest(`/api/admin/doctors/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    token: tokenOrThrow(token),
    body: payload,
  });
}

export function fetchAdminCauses(token) {
  return apiRequest('/api/admin/causes', { token: tokenOrThrow(token) });
}

export function createAdminCause(token, payload) {
  return apiRequest('/api/admin/causes', {
    method: 'POST',
    token: tokenOrThrow(token),
    body: payload,
  });
}

export function updateAdminCause(token, id, patch) {
  return apiRequest(`/api/admin/causes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    token: tokenOrThrow(token),
    body: patch,
  });
}

export function deleteAdminCause(token, id) {
  return apiRequest(`/api/admin/causes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token: tokenOrThrow(token),
  });
}

export function fetchAdminReports(token) {
  return apiRequest('/api/admin/reports', { token: tokenOrThrow(token) });
}

export function updateAdminReport(token, id, payload) {
  return apiRequest(`/api/admin/reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    token: tokenOrThrow(token),
    body: payload,
  });
}

export function fetchAuditLog(token) {
  return apiRequest('/api/admin/audit-log', { token: tokenOrThrow(token) });
}

/** Authenticated binary download (credential PDF). */
export async function downloadCredentialPdf(token, path, fallbackName = 'credential.pdf') {
  const response = await fetch(`${API_URL}${path}`, {
    headers: { Authorization: `Bearer ${tokenOrThrow(token)}` },
  });
  if (!response.ok) {
    throw new Error('The credential PDF could not be downloaded.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
