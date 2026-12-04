import { apiRequest } from './client.js';

// Place search through the EquipShare server (which calls the geocoding provider).
// Returns { results: [{ label, latitude, longitude, kind }], cached, attribution }.
export function searchPlaces(q, { signal } = {}) {
  return apiRequest(`/places/search?${new URLSearchParams({ q })}`, { signal });
}
