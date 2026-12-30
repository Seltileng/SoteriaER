// Repository over Supabase (PostgreSQL).
// Uses the service-role client, which lives only on the server and
// bypasses Row Level Security — route-level auth/validation above it
// is what scopes patients/doctors/hospitals to their own data and
// admins to /api/admin.

import { HttpError } from './lib.js';

function unwrap(result) {
  if (result.error) {
    const err = new Error(result.error.message || 'Database error.');
    err.status = 500;
    err.code = result.error.code;
    throw err;
  }
  return result.data;
}

function conflict(message) {
  const err = new Error(message);
  err.status = 409;
  return err;
}

const DOCTOR_COLUMNS = [
  'email',
  'full_name',
  'phone',
  'specialty',
  'bio',
  'hospital_id',
  'consultation_fee_ngn',
  'status',
  'rejection_reason',
  'credential_id',
  'reviewed_at',
  'reviewed_by',
  'is_demo',
];

function pickDoctorPatch(patch) {
  const out = {};
  for (const key of DOCTOR_COLUMNS) {
    if (patch[key] !== undefined) out[key] = patch[key];
  }
  return out;
}

export function createSupabaseRepository(supabase) {
  const credentialBucket = () => supabase.storage.from('doctor-credentials');

  async function attachCredentials(rows) {
    const list = Array.isArray(rows) ? rows : rows ? [rows] : [];
    const ids = [...new Set(list.map((row) => row.credential_id).filter(Boolean))];
    if (ids.length === 0) {
      return list.map((row) => (row ? { ...row, credential: null } : row));
    }
    const { data, error } = await supabase
      .from('doctor_credentials')
      .select('*')
      .in('id', ids);
    if (error) unwrap({ error });
    const byId = new Map((data ?? []).map((row) => [String(row.id), row]));
    return list.map((row) =>
      row ? { ...row, credential: byId.get(String(row.credential_id)) || null } : row,
    );
  }

  return {
    // -------------------------------------------------------------- existing
    async listVerifiedHospitals() {
      const { data, error } = await supabase
        .from('hospitals')
        .select('*')
        .eq('verified', true);
      if (error) unwrap({ error });
      return data ?? [];
    },

    async listNearbyHospitals({
      demo = false,
      bounds = null,
      origin = null,
      radiusM = null,
      page = 1,
      pageSize = 100,
    } = {}) {
      const { data, error } = await supabase.rpc('nearby_hospitals', {
        p_demo: Boolean(demo),
        p_south: bounds?.south ?? null,
        p_west: bounds?.west ?? null,
        p_north: bounds?.north ?? null,
        p_east: bounds?.east ?? null,
        p_lat: origin?.lat ?? null,
        p_lng: origin?.lng ?? null,
        p_radius_m: radiusM,
        p_limit: pageSize,
        p_offset: (page - 1) * pageSize,
      });
      if (error) unwrap({ error });
      const rows = data ?? [];
      const total = rows.length > 0 ? Number(rows[0].total_count) : 0;
      return {
        rows: rows.map(({ total_count: _total, ...row }) => row),
        total,
      };
    },

    async listAllHospitals() {
      const { data, error } = await supabase
        .from('hospitals')
        .select('*')
        .order('name', { ascending: true });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async getHospitalById(id) {
      const { data, error } = await supabase
        .from('hospitals')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async createHospital(row) {
      const { data, error } = await supabase
        .from('hospitals')
        .insert({ ...row, updated_at: new Date().toISOString() })
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    async updateHospital(id, patch) {
      const { data, error } = await supabase
        .from('hospitals')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async deleteHospital(id) {
      const { data, error } = await supabase
        .from('hospitals')
        .delete()
        .eq('id', id)
        .select('id')
        .maybeSingle();
      if (error) unwrap({ error });
      return Boolean(data);
    },

    async createAlert({ hospital_id, note, is_demo = false }) {
      const { data, error } = await supabase
        .from('alerts')
        .insert({ hospital_id, note, is_demo: Boolean(is_demo) })
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    async listAlertsForHospital(hospitalId, limit = 100) {
      const { data, error } = await supabase
        .from('alerts')
        .select('*')
        .eq('hospital_id', hospitalId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) unwrap({ error });
      return data ?? [];
    },

    async getProfile(userId) {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async updateProfile(userId, patch) {
      const clean = {};
      for (const key of ['full_name', 'phone', 'hospital_id']) {
        if (patch[key] !== undefined) clean[key] = patch[key];
      }
      if (Object.keys(clean).length === 0) return this.getProfile(userId);
      const { data, error } = await supabase
        .from('profiles')
        .update(clean)
        .eq('user_id', userId)
        .select('*')
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async recordConsent(userId, row) {
      const { data, error } = await supabase
        .from('consents')
        .insert({
          user_id: userId,
          version: row.version,
          accepted_at: row.accepted_at || new Date().toISOString(),
          is_demo: Boolean(row.is_demo),
        })
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    // -------------------------------------------------------- doctor profiles
    async getDoctorProfile(userId) {
      const { data, error } = await supabase
        .from('doctor_profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) unwrap({ error });
      if (!data) return null;
      const [withCredential] = await attachCredentials([data]);
      return withCredential;
    },

    async listDoctors({ status, hospitalId } = {}) {
      let query = supabase.from('doctor_profiles').select('*').order('created_at', { ascending: false });
      if (status) query = query.eq('status', status);
      if (hospitalId) query = query.eq('hospital_id', hospitalId);
      const { data, error } = await query;
      if (error) unwrap({ error });
      return attachCredentials(data ?? []);
    },

    async upsertDoctorProfile(userId, patch) {
      const clean = pickDoctorPatch(patch);
      const { data, error } = await supabase
        .from('doctor_profiles')
        .upsert(
          { user_id: userId, ...clean, updated_at: new Date().toISOString() },
          { onConflict: 'user_id' },
        )
        .select('*')
        .single();
      if (error) unwrap({ error });
      const [withCredential] = await attachCredentials([data]);
      return withCredential;
    },

    async updateDoctorProfile(userId, patch) {
      const clean = pickDoctorPatch(patch);
      const { data, error } = await supabase
        .from('doctor_profiles')
        .update({ ...clean, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .select('*')
        .maybeSingle();
      if (error) unwrap({ error });
      if (!data) return null;
      const [withCredential] = await attachCredentials([data]);
      return withCredential;
    },

    async createCredential(row) {
      const { data, error } = await supabase
        .from('doctor_credentials')
        .insert(row)
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    async getCredentialById(id) {
      const { data, error } = await supabase
        .from('doctor_credentials')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async uploadCredentialFile(path, buffer) {
      const { error } = await credentialBucket().upload(path, buffer, {
        contentType: 'application/octet-stream',
        upsert: false,
      });
      if (error) unwrap({ error });
      return true;
    },

    async downloadCredentialFile(path) {
      const { data, error } = await credentialBucket().download(path);
      if (error) unwrap({ error });
      return Buffer.from(await data.arrayBuffer());
    },

    // ------------------------------------------------------------ invitations
    async createInvitation(row) {
      const { data, error } = await supabase
        .from('doctor_invitations')
        .insert(row)
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    async getInvitationByToken(token) {
      const { data, error } = await supabase
        .from('doctor_invitations')
        .select('*')
        .eq('token', token)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async getInvitationById(id) {
      const { data, error } = await supabase
        .from('doctor_invitations')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async getPendingInvitation(hospitalId, email) {
      const { data, error } = await supabase
        .from('doctor_invitations')
        .select('*')
        .eq('hospital_id', hospitalId)
        .eq('email', email)
        .eq('status', 'pending')
        .limit(1)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async listInvitationsForHospital(hospitalId) {
      const { data, error } = await supabase
        .from('doctor_invitations')
        .select('*')
        .eq('hospital_id', hospitalId)
        .order('created_at', { ascending: false });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async updateInvitation(id, patch) {
      const { data, error } = await supabase
        .from('doctor_invitations')
        .update(patch)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    // ------------------------------------------------------------ availability
    async createAvailability(row) {
      const { data, error } = await supabase
        .from('doctor_availability')
        .insert(row)
        .select('*')
        .single();
      if (error) {
        if (error.code === '23505') throw conflict('That availability slot already exists.');
        unwrap({ error });
      }
      return data;
    },

    async getAvailabilityById(id) {
      const { data, error } = await supabase
        .from('doctor_availability')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async listAvailabilityForDoctor(doctorId) {
      const { data, error } = await supabase
        .from('doctor_availability')
        .select('*')
        .eq('doctor_id', doctorId)
        .order('starts_at', { ascending: true });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async deleteAvailability(id) {
      const { data, error } = await supabase
        .from('doctor_availability')
        .delete()
        .eq('id', id)
        .select('id')
        .maybeSingle();
      if (error) unwrap({ error });
      return Boolean(data);
    },

    // -------------------------------------------------------------- appointments
    async createAppointment(row) {
      const { data, error } = await supabase
        .from('appointments')
        .insert(row)
        .select('*')
        .single();
      if (error) {
        if (error.code === '23505') {
          throw conflict('That slot has just been booked. Choose another time.');
        }
        unwrap({ error });
      }
      return data;
    },

    async getAppointmentById(id) {
      const { data, error } = await supabase
        .from('appointments')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async listAppointmentsForPatient(patientId) {
      const { data, error } = await supabase
        .from('appointments')
        .select('*')
        .eq('patient_id', patientId)
        .order('starts_at', { ascending: false });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async listAppointmentsForDoctor(doctorId) {
      const { data, error } = await supabase
        .from('appointments')
        .select('*')
        .eq('doctor_id', doctorId)
        .order('starts_at', { ascending: false });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async listAppointmentsForHospital(hospitalId) {
      const { data, error } = await supabase
        .from('appointments')
        .select('*')
        .eq('hospital_id', hospitalId)
        .order('starts_at', { ascending: false });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async listAllAppointments() {
      const { data, error } = await supabase
        .from('appointments')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async getActiveAppointmentForAvailability(availabilityId) {
      const { data, error } = await supabase
        .from('appointments')
        .select('*')
        .eq('availability_id', availabilityId)
        .in('status', ['pending_payment', 'confirmed'])
        .limit(1)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async updateAppointment(id, patch) {
      const { data, error } = await supabase
        .from('appointments')
        .update(patch)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) {
        if (error.code === '23505') {
          throw conflict('That slot has just been booked. Choose another time.');
        }
        unwrap({ error });
      }
      return data ?? null;
    },

    // ---------------------------------------------------------------- payments
    async createPayment(row) {
      const { data, error } = await supabase
        .from('payments')
        .insert(row)
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    async getPaymentByReference(reference) {
      const { data, error } = await supabase
        .from('payments')
        .select('*')
        .eq('reference', reference)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async updatePayment(id, patch) {
      const { data, error } = await supabase
        .from('payments')
        .update(patch)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async listAllPayments() {
      const { data, error } = await supabase
        .from('payments')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async createRefund(row) {
      const { data, error } = await supabase
        .from('refunds')
        .insert(row)
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    // ---------------------------------------------------------- clinical data
    async getConsultationNote(appointmentId) {
      const { data, error } = await supabase
        .from('consultation_notes')
        .select('*')
        .eq('appointment_id', appointmentId)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async upsertConsultationNote(row) {
      const { data, error } = await supabase
        .from('consultation_notes')
        .upsert(row, { onConflict: 'appointment_id' })
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    async getPatientProfile(userId) {
      const { data, error } = await supabase
        .from('patient_profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async upsertPatientProfile(userId, patch) {
      const { data, error } = await supabase
        .from('patient_profiles')
        .upsert(
          { user_id: userId, ...patch, updated_at: new Date().toISOString() },
          { onConflict: 'user_id' },
        )
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    // ----------------------------------------------------------------- ratings
    async getRatingByAppointment(appointmentId) {
      const { data, error } = await supabase
        .from('doctor_ratings')
        .select('*')
        .eq('appointment_id', appointmentId)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async createRating(row) {
      const { data, error } = await supabase
        .from('doctor_ratings')
        .insert(row)
        .select('*')
        .single();
      if (error) {
        if (error.code === '23505') throw conflict('You have already rated this consultation.');
        unwrap({ error });
      }
      return data;
    },

    async getDoctorRatingSummary(doctorId) {
      const { data, error } = await supabase
        .from('doctor_ratings')
        .select('rating')
        .eq('doctor_id', doctorId);
      if (error) unwrap({ error });
      const rows = data ?? [];
      const count = rows.length;
      const average = count
        ? rows.reduce((sum, row) => sum + Number(row.rating || 0), 0) / count
        : 0;
      return { count, average };
    },

    async listRatingsForDoctor(doctorId) {
      const { data, error } = await supabase
        .from('doctor_ratings')
        .select('*')
        .eq('doctor_id', doctorId)
        .order('created_at', { ascending: false });
      if (error) unwrap({ error });
      return data ?? [];
    },

    // ---------------------------------------------------------------- reports
    async createReport(row) {
      const { data, error } = await supabase
        .from('reports')
        .insert(row)
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    async listReportsForUser(userId) {
      const { data, error } = await supabase
        .from('reports')
        .select('*')
        .eq('reporter_id', userId)
        .order('created_at', { ascending: false });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async listAllReports() {
      const { data, error } = await supabase
        .from('reports')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async getReportById(id) {
      const { data, error } = await supabase
        .from('reports')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async updateReport(id, patch) {
      const { data, error } = await supabase
        .from('reports')
        .update(patch)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    // ---------------------------------------------------------- donation causes
    async listActiveCauses() {
      const { data, error } = await supabase
        .from('donation_causes')
        .select('*')
        .eq('active', true)
        .order('created_at', { ascending: true });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async listAllCauses() {
      const { data, error } = await supabase
        .from('donation_causes')
        .select('*')
        .order('created_at', { ascending: true });
      if (error) unwrap({ error });
      return data ?? [];
    },

    async getCauseById(id) {
      const { data, error } = await supabase
        .from('donation_causes')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async createCause(row) {
      const { data, error } = await supabase
        .from('donation_causes')
        .insert(row)
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    async updateCause(id, patch) {
      const { data, error } = await supabase
        .from('donation_causes')
        .update(patch)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) unwrap({ error });
      return data ?? null;
    },

    async deleteCause(id) {
      const { data, error } = await supabase
        .from('donation_causes')
        .delete()
        .eq('id', id)
        .select('id')
        .maybeSingle();
      if (error) unwrap({ error });
      return Boolean(data);
    },

    // --------------------------------------------------------------- audit log
    async createAuditLog(row) {
      const { data, error } = await supabase
        .from('audit_logs')
        .insert(row)
        .select('*')
        .single();
      if (error) unwrap({ error });
      return data;
    },

    async listAuditLogs(limit = 200) {
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) unwrap({ error });
      return data ?? [];
    },

    // ----------------------------------------------------------- notifications
    async createNotifications(rows) {
      const { data, error } = await supabase
        .from('notifications')
        .insert(rows)
        .select('*');
      if (error) unwrap({ error });
      return data ?? [];
    },

    async listNotificationsForUser(userId) {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('scheduled_for', { ascending: true })
        .limit(100);
      if (error) unwrap({ error });
      return data ?? [];
    },

    async deleteScheduledNotificationsForAppointment(appointmentId) {
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('appointment_id', appointmentId)
        .eq('status', 'scheduled');
      if (error) unwrap({ error });
      return true;
    },
  };
}
