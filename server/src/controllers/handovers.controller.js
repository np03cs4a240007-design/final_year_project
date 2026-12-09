import { getBookingDetails } from '../services/booking.service.js';
import { confirmHandover, issueHandoverCode, previewHandover } from '../services/handover.service.js';
import { parseId } from '../utils/params.js';

// POST /api/bookings/:id/handover/code (renter). The server chooses the stage.
export async function issueCode(req, res) {
  const bookingId = parseId(req.params.id, 'This booking does not exist.');
  // The response holds a live secret: never cache it.
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ handoverCode: await issueHandoverCode(req.user, bookingId) });
}

// POST /api/handovers/preview (owner). Checks a code without recording anything.
export async function preview(req, res) {
  res.json({ preview: await previewHandover(req.user, req.body) });
}

// POST /api/handovers/confirm (owner). Records the pickup or return.
export async function confirm(req, res) {
  const result = await confirmHandover(req.user, req.body);
  res.status(201).json({
    handover: result.event,
    completed: result.completed,
    booking: await getBookingDetails(result.bookingId, req.user),
  });
}
