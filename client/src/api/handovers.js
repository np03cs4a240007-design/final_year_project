import { apiRequest } from './client.js';

// Renter: opens a fresh handover code for the booking's next stage (the server picks it).
// Returns { stage, qrPayload, manualCode, issuedAt, expiresAt, validForSeconds, reference }.
export async function openHandoverCode(bookingId) {
  const data = await apiRequest(`/bookings/${encodeURIComponent(bookingId)}/handover/code`, { method: 'POST', body: {} });
  return data.handoverCode;
}

// Owner: body is { token, expectedBookingId? } (scanned QR) or { bookingId, code } (manual code).
// Checks the code without recording anything. Returns { stage, method, expiresAt, booking }.
export async function previewHandover(body) {
  const data = await apiRequest('/handovers/preview', { method: 'POST', body });
  return data.preview;
}

// Owner: records the pickup or return. Returns { handover, completed, booking }.
export function confirmHandover(body) {
  return apiRequest('/handovers/confirm', { method: 'POST', body });
}
