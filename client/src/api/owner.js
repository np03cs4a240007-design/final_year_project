import { apiRequest } from './client.js';

// Availability: periods the owner marks a listing unavailable.
// Returns { listing, blocks, bookings } (adding also returns pendingRequestsAffected).
export function listBlockedDates(listingId, { signal } = {}) {
  return apiRequest(`/owner/equipment/${encodeURIComponent(listingId)}/blocked-dates`, { signal });
}
export function addBlockedDates(listingId, { startDate, endDate, reason }) {
  return apiRequest(`/owner/equipment/${listingId}/blocked-dates`, { method: 'POST', body: { startDate, endDate, reason } });
}
export function removeBlockedDates(listingId, blockId) {
  return apiRequest(`/owner/equipment/${listingId}/blocked-dates/${blockId}`, { method: 'DELETE' });
}

// Fee and deposit records of bookings on the owner's listings: { items, page, totalPages, total }.
export function listOwnerPayments(params, { signal } = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== ''));
  return apiRequest(`/owner/payments?${query}`, { signal });
}
