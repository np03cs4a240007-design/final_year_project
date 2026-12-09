import {
  approveBooking,
  cancelBooking,
  createBooking,
  getBookingDetails,
  listOwnerBookings,
  listRenterBookings,
  rejectBooking,
} from '../services/booking.service.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/params.js';
import { BOOKING_STATUSES } from '../validation/booking.schemas.js';

const bookingId = (req) => parseId(req.params.id, 'This booking does not exist.');

function statusFilter(req) {
  const { status } = req.query;
  if (status === undefined || status === '') return undefined;
  if (!BOOKING_STATUSES.includes(status)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some filters need attention.', [
      { field: 'status', message: `Use one of: ${BOOKING_STATUSES.join(', ')}.` },
    ]);
  }
  return status;
}

// POST /api/bookings. The renter is the signed-in user; price comes from the listing.
export async function create(req, res) {
  res.status(201).json({ booking: await createBooking(req.user, req.body) });
}

// GET /api/bookings/mine
export async function listMine(req, res) {
  res.json(await listRenterBookings(req.user, statusFilter(req)));
}

// GET /api/owner/bookings
export async function listForOwner(req, res) {
  res.json(await listOwnerBookings(req.user, statusFilter(req)));
}

// GET /api/bookings/:id
export async function getOne(req, res) {
  res.json({ booking: await getBookingDetails(bookingId(req), req.user) });
}

// POST /api/bookings/:id/approve
export async function approve(req, res) {
  res.json({ booking: await approveBooking(req.user, bookingId(req), req.body) });
}

// POST /api/bookings/:id/reject
export async function reject(req, res) {
  res.json({ booking: await rejectBooking(req.user, bookingId(req), req.body) });
}

// POST /api/bookings/:id/cancel
export async function cancel(req, res) {
  res.json({ booking: await cancelBooking(req.user, bookingId(req), req.body) });
}
