import { API_URL } from './config';
import {
  normalizeAlerts,
  normalizeHospital,
  normalizeHospitals,
} from './hospitals';

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function defaultMessageForStatus(status) {
  if (status === 0) {
    return "Can't reach the hospital service. Check your connection and try again.";
  }
  if (status === 400 || status === 422) return 'Some details were not accepted. Please check them and try again.';
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return "You don't have permission to do that.";
  if (status === 404) return 'That hospital is no longer listed.';
  if (status === 409) return 'That changed somewhere else. Refresh and try again.';
  if (status >= 500) return 'The hospital service is having trouble. Please try again shortly.';
  return `Request failed (${status}). Please try again.`;
}

function extractErrorMessage(payload) {
  if (!payload) return '';
  if (typeof payload === 'string') return payload;
  if (typeof payload.error === 'string') return payload.error;
  if (payload.error && typeof payload.error.message === 'string') return payload.error.message;
  if (typeof payload.message === 'string') return payload.message;
  return '';
}

export async function apiRequest(path, { method = 'GET', body, token, signal } = {}) {
  if (!API_URL) {
    throw new ApiError(
      'SoteriaER is not configured to reach the hospital service. Set VITE_API_URL and reload.',
      503,
    );
  }

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError(defaultMessageForStatus(0), 0);
  }

  const text = await response.text().catch(() => '');
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const serverMessage = extractErrorMessage(payload);
    // Prefer our clear session message on 401; otherwise trust a specific server explanation.
    const message =
      response.status === 401
        ? defaultMessageForStatus(401)
        : serverMessage || defaultMessageForStatus(response.status);
    throw new ApiError(message, response.status);
  }

  if (!text) return null;
  if (payload === null) {
    throw new ApiError('The hospital service sent an unexpected response. Please try again.', 502);
  }
  return payload;
}

function requireToken(token) {
  if (!token) throw new ApiError(defaultMessageForStatus(401), 401);
  return token;
}

function unwrapHospital(payload) {
  if (payload && typeof payload === 'object' && payload.hospital) return payload.hospital;
  return payload;
}

export async function fetchHospitals({ lat, lng, signal, token = null, demo = false } = {}) {
  const query = new URLSearchParams();
  if (Number.isFinite(lat)) query.set('lat', String(lat));
  if (Number.isFinite(lng)) query.set('lng', String(lng));
  if (demo) query.set('demo', '1');
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const data = await apiRequest(`/api/hospitals${suffix}`, {
    signal,
    token: token || undefined,
  });
  // Public results are verified-only and never mix real and demo rows; filter
  // defensively in case an upstream response ever includes the wrong mode.
  return normalizeHospitals(data).filter(
    (hospital) => hospital.verified && hospital.isDemo === Boolean(demo),
  );
}

export async function fetchNearbyHospitals({
  bounds,
  lat,
  lng,
  radiusKm,
  page = 1,
  pageSize = 50,
  signal,
  token = null,
  demo = false,
} = {}) {
  const query = new URLSearchParams();
  if (
    bounds &&
    [bounds.south, bounds.west, bounds.north, bounds.east].every(Number.isFinite)
  ) {
    query.set(
      'bounds',
      `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`,
    );
  }
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    query.set('lat', String(lat));
    query.set('lng', String(lng));
  }
  if (Number.isFinite(radiusKm)) query.set('radiusKm', String(radiusKm));
  query.set('page', String(page));
  query.set('pageSize', String(pageSize));
  if (demo) query.set('demo', '1');
  const data = await apiRequest(`/api/hospitals/nearby?${query.toString()}`, {
    signal,
    token: token || undefined,
  });
  const hospitals = normalizeHospitals(data).filter(
    (hospital) => hospital.isDemo === Boolean(demo),
  );
  const total = Number.isFinite(Number(data?.total))
    ? Number(data.total)
    : hospitals.length;
  return {
    hospitals,
    page: Number(data?.page) || page,
    pageSize: Number(data?.pageSize) || pageSize,
    total,
    hasMore: Boolean(data?.hasMore),
  };
}

export async function sendAlert({ hospitalId, note, token = null, demo = false }) {
  const suffix = demo ? '?demo=1' : '';
  return apiRequest(`/api/alerts${suffix}`, {
    method: 'POST',
    token: token || undefined,
    body: { hospitalId, note },
  });
}

export async function getStaffHospital(token) {
  const data = await apiRequest('/api/staff/hospital', { token: requireToken(token) });
  return normalizeHospital(unwrapHospital(data));
}

export async function updateStaffHospital(token, patch) {
  return apiRequest('/api/staff/hospital', {
    method: 'PATCH',
    token: requireToken(token),
    body: patch,
  });
}

export async function getStaffAlerts(token) {
  const data = await apiRequest('/api/staff/alerts', { token: requireToken(token) });
  return normalizeAlerts(data);
}

export async function createAdminHospital(token, payload) {
  const data = await apiRequest('/api/admin/hospitals', {
    method: 'POST',
    token: requireToken(token),
    body: payload,
  });
  const hospital = unwrapHospital(data);
  return hospital ? normalizeHospital({ ...payload, ...hospital }) : null;
}

export async function updateAdminHospital(token, id, patch) {
  return apiRequest(`/api/admin/hospitals/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    token: requireToken(token),
    body: patch,
  });
}

export async function deleteAdminHospital(token, id) {
  return apiRequest(`/api/admin/hospitals/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token: requireToken(token),
  });
}

/** Admin list includes unverified listings so they can be reviewed and verified. */
export async function fetchAdminHospitals(token, signal) {
  const data = await apiRequest('/api/admin/hospitals', {
    token: requireToken(token),
    signal,
  });
  return normalizeHospitals(data);
}
