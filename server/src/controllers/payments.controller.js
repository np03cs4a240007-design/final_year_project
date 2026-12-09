import { getPaymentLedger, performPaymentAction } from '../services/payment.service.js';
import { parseId } from '../utils/params.js';

// GET /api/bookings/:id/payments
export async function getLedger(req, res) {
  const bookingId = parseId(req.params.id, 'This booking does not exist.');
  res.json({ payments: await getPaymentLedger(bookingId, req.user) });
}

// POST /api/payments/:id/actions
export async function act(req, res) {
  const recordId = parseId(req.params.id, 'This payment record does not exist.');
  res.json({ payments: await performPaymentAction(req.user, recordId, req.body) });
}
