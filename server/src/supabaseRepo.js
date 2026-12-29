// Repository over Supabase (PostgreSQL).
// Uses the service-role client, which lives only on the server and
// bypasses Row Level Security — route-level auth/validation above it
// is what scopes staff to their own hospital and admins to /api/admin.

function unwrap(result) {
  if (result.error) {
    const err = new Error(result.error.message || 'Database error.');
    err.status = 500;
    throw err;
  }
  return result.data;
}

export function createSupabaseRepository(supabase) {
  return {
    async listVerifiedHospitals() {
      const { data, error } = await supabase
        .from('hospitals')
        .select('*')
        .eq('verified', true);
      if (error) unwrap({ error });
      return data ?? [];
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
        // Touch updated_at on every write (also done by the DB trigger).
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

    async createAlert({ hospital_id, note }) {
      const { data, error } = await supabase
        .from('alerts')
        .insert({ hospital_id, note })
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
  };
}
