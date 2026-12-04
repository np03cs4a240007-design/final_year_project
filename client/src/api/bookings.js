import { apiRequest } from './client.js';

// startAt / endAt are ISO 8601 instants with an offset, e.g. 2026-11-15T09:00:00+05:45.
export async function requestBooking({ equipmentId, startAt, endAt, renterNote }) {
  const data = await apiRequest('/bookings', { method: 'POST', body: { equipmentId, startAt, endAt, renterNote } });
  return data.booking;
}

export async function getBooking(id, { signal } = {}) {
  const data = await apiRequest(`/bookings/${encodeURIComponent(id)}`, { signal });
  return data.booking;
}

// Returns { items, counts }.
export function listMyBookings({ signal } = {}) {
  return apiRequest('/bookings/mine', { signal });
}

export function listOwnerBookings({ signal } = {}) {
  return apiRequest('/owner/bookings', { signal });
}

// action: 'approve' | 'reject' | 'cancel'. body: { note } for approve, { reason } otherwise.
export async function decideBooking(id, action, body = {}) {
  const data = await apiRequest(`/bookings/${id}/${action}`, { method: 'POST', body });
  return data.booking;
}
