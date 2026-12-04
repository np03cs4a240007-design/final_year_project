import { apiRequest } from './client.js';

// Returns the booking's payment ledger: { totals, rentalFee, deposit, history, viewerRole, ... }.
export async function getPayments(bookingId, { signal } = {}) {
  const data = await apiRequest(`/bookings/${encodeURIComponent(bookingId)}/payments`, { signal });
  return data.payments;
}

// body: { action, amount?, retainedAmount?, method?, methodDetail?, reference?, mode?, note? }
export async function recordPaymentAction(recordId, body) {
  const data = await apiRequest(`/payments/${recordId}/actions`, { method: 'POST', body });
  return data.payments;
}
