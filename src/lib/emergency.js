import data from '../../shared/countries.json';

export const COUNTRIES = data.countries || [];
export const EMERGENCY_ATTRIBUTION = data.meta?.emergencySources || [];

const byCode = new Map(COUNTRIES.map((country) => [String(country.code).toUpperCase(), country]));

export const FALLBACK_EMERGENCY_NUMBER = '112';

export function countryByCode(code) {
  if (!code) return null;
  return byCode.get(String(code).toUpperCase()) || null;
}

export function countryByName(name) {
  if (!name) return null;
  const needle = String(name).trim().toLowerCase();
  return (
    COUNTRIES.find((country) => country.name.toLowerCase() === needle) ||
    COUNTRIES.find((country) => (country.capital || '').toLowerCase() === needle) ||
    null
  );
}

/** Shape the verified/unverified emergency data for display. */
export function emergencyInfoForCountry(code) {
  const country = countryByCode(code);
  if (!country) return null;
  const numbers = Array.isArray(country.emergencyNumbers) ? country.emergencyNumbers : [];
  return {
    country,
    code: country.code,
    name: country.name,
    capital: country.capital,
    numbers,
    services: country.emergencyServices || null,
    verified: Boolean(country.emergencyVerified),
    source: country.emergencySource || null,
    note: country.emergencyNote || '',
    primary: numbers[0] || FALLBACK_EMERGENCY_NUMBER,
  };
}

export function emergencyInfoForPlace(place) {
  if (!place) return null;
  const code = place.countryCode || place.country_code || null;
  let info = emergencyInfoForCountry(code);
  if (!info && place.country) info = emergencyInfoForCountry(countryByName(place.country)?.code);
  return info;
}

export function emergencyInfoForCountryName(name) {
  const country = countryByName(name);
  return country ? emergencyInfoForCountry(country.code) : null;
}

export function primaryEmergencyNumber(info) {
  return info?.primary || FALLBACK_EMERGENCY_NUMBER;
}

export function emergencyTelHref(number) {
  const cleaned = String(number || '').replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : '';
}

const COUNTRY_STORAGE_KEY = 'soteriaer_country_code_v1';
export const COUNTRY_CHANGE_EVENT = 'soteriaer:country-change';

/** Remember the last country the visitor selected so every Call button follows it. */
export function getStoredCountryCode() {
  try {
    return localStorage.getItem(COUNTRY_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredCountryCode(code) {
  const value = code ? String(code).toUpperCase() : '';
  try {
    if (value) localStorage.setItem(COUNTRY_STORAGE_KEY, value);
    else localStorage.removeItem(COUNTRY_STORAGE_KEY);
  } catch {
    // Private mode or disabled storage: fall back to in-page state.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(COUNTRY_CHANGE_EVENT, { detail: value || null }));
  }
}
