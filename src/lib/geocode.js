const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';

/**
 * Search for Nigerian cities and addresses using OpenStreetMap Nominatim.
 * User-triggered only (no autocomplete) to respect the public usage policy.
 */
export async function searchPlaces(query, { signal } = {}) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  const params = new URLSearchParams({
    format: 'jsonv2',
    countrycodes: 'ng',
    limit: '5',
    addressdetails: '0',
    'accept-language': 'en',
    q: trimmed,
  });

  let response;
  try {
    response = await fetch(`${NOMINATIM_SEARCH_URL}?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error(
      "Couldn't search cities and addresses. Check your connection and try again.",
    );
  }

  if (!response.ok) {
    throw new Error("Couldn't search cities and addresses right now. Please try again.");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('The address search returned an unexpected response. Please try again.');
  }

  if (!Array.isArray(data)) return [];

  return data
    .map((item) => ({
      id: String(item.place_id ?? `${item.lat},${item.lon}`),
      label: String(item.display_name || item.name || trimmed),
      lat: Number(item.lat),
      lng: Number(item.lon),
    }))
    .filter((place) => Number.isFinite(place.lat) && Number.isFinite(place.lng));
}
