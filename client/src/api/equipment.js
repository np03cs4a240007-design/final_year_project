import { apiRequest } from './client.js';

export async function listCategories({ signal } = {}) {
  const data = await apiRequest('/categories', { signal });
  return data.categories;
}

const toQuery = (params) => new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''));

// params: { q, category, city, condition, minRate, maxRate, from, to, available, lat, lng, radiusKm, sort, page, pageSize }
export function searchEquipment(params, { signal } = {}) {
  return apiRequest(`/equipment?${toQuery(params)}`, { signal });
}

// Same filters, as map markers. Returns { items, total, truncated, limit, withoutLocation, filters }.
export function mapEquipment(params, { signal } = {}) {
  return apiRequest(`/equipment/map?${toQuery(params)}`, { signal });
}

export async function getEquipment(id, { signal } = {}) {
  const data = await apiRequest(`/equipment/${encodeURIComponent(id)}`, { signal });
  return data.listing;
}

// startAt / endAt: ISO instants with offset.
// Returns { startAt, endAt, durationMinutes, available, reasons, conflicts, quote, checkedAt }.
export async function checkAvailability(id, { startAt, endAt }, { signal } = {}) {
  const query = new URLSearchParams({ startAt, endAt });
  const data = await apiRequest(`/equipment/${encodeURIComponent(id)}/availability?${query}`, { signal });
  return data.availability;
}

export async function createEquipment(listing) {
  const data = await apiRequest('/equipment', { method: 'POST', body: listing });
  return data.listing;
}

export async function updateEquipment(id, changes) {
  const data = await apiRequest(`/equipment/${id}`, { method: 'PATCH', body: changes });
  return data.listing;
}

// Returns { listing, openBookingCount }.
export function setEquipmentStatus(id, status, reason) {
  return apiRequest(`/equipment/${id}/status`, { method: 'PATCH', body: reason ? { status, reason } : { status } });
}

export async function uploadEquipmentPhotos(id, files) {
  const form = new FormData();
  for (const file of files) form.append('photos', file);
  const data = await apiRequest(`/equipment/${id}/images`, { method: 'POST', body: form });
  return data.images;
}

export async function deleteEquipmentPhoto(id, imageId) {
  const data = await apiRequest(`/equipment/${id}/images/${imageId}`, { method: 'DELETE' });
  return data.images;
}

// Returns { items, counts }.
export function listMyEquipment({ status, signal } = {}) {
  return apiRequest(`/owner/equipment${status ? `?status=${encodeURIComponent(status)}` : ''}`, { signal });
}
