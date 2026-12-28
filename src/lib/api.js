import { API_URL, DEMO_MODE } from './config';
import {
  demoAdminCreateHospital,
  demoAdminDeleteHospital,
  demoAdminUpdateHospital,
  demoCreateAlert,
  demoGetStaffAlerts,
  demoGetStaffHospital,
  demoListHospitals,
  demoUpdateStaffHospital,
} from './demoBackend';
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

async function request(path, { method = 'GET', body, token, signal } = {}) {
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

export async function fetchHospitals({ lat, lng, signal } = {}) {
  if (DEMO_MODE) {
    const data = await demoListHospitals({ lat, lng });
    return normalizeHospitals(data);
  }

  const query = new URLSearchParams();
  if (Number.isFinite(lat)) query.set('lat', String(lat));
  if (Number.isFinite(lng)) query.set('lng', String(lng));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const data = await request(`/api/hospitals${suffix}`, { signal });
  return normalizeHospitals(data);
}

export async function sendAlert({ hospitalId, note }) {
  if (DEMO_MODE) {
    return demoCreateAlert({ hospitalId, note });
  }
  return request('/api/alerts', {
    method: 'POST',
    body: { hospitalId, note },
  });
}

export async function getStaffHospital(token) {
  if (DEMO_MODE) {
    const data = await demoGetStaffHospital();
    return normalizeHospital(data);
  }
  const data = await request('/api/staff/hospital', { token: requireToken(token) });
  return normalizeHospital(unwrapHospital(data));
}

export async function updateStaffHospital(token, patch) {
  if (DEMO_MODE) {
    const data = await demoUpdateStaffHospital(patch);
    return normalizeHospital(data);
  }
  return request('/api/staff/hospital', {
    method: 'PATCH',
    token: requireToken(token),
    body: patch,
  });
}

export async function getStaffAlerts(token) {
  if (DEMO_MODE) {
    const data = await demoGetStaffAlerts();
    return normalizeAlerts(data);
  }
  const data = await request('/api/staff/alerts', { token: requireToken(token) });
  return normalizeAlerts(data);
}

export async function createAdminHospital(token, payload) {
  if (DEMO_MODE) {
    const data = await demoAdminCreateHospital(payload);
    return normalizeHospital(data);
  }
  const data = await request('/api/admin/hospitals', {
    method: 'POST',
    token: requireToken(token),
    body: payload,
  });
  const hospital = unwrapHospital(data);
  return hospital ? normalizeHospital({ ...payload, ...hospital }) : null;
}

export async function updateAdminHospital(token, id, patch) {
  if (DEMO_MODE) {
    const data = await demoAdminUpdateHospital(id, patch);
    return normalizeHospital(data);
  }
  return request(`/api/admin/hospitals/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    token: requireToken(token),
    body: patch,
  });
}

export async function deleteAdminHospital(token, id) {
  if (DEMO_MODE) {
    return demoAdminDeleteHospital(id);
  }
  return request(`/api/admin/hospitals/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token: requireToken(token),
  });
}

/** Admin has no dedicated list endpoint in the API spec, so it reuses the public list. */
export async function fetchAdminHospitals(signal) {
  return fetchHospitals({ lat: 9.0765, lng: 7.3986, signal });
}

export { DEMO_MODE };
