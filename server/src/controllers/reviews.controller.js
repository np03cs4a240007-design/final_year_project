import {
  createReview, getBookingReviews, getListingReviews, listReviewsForModeration, moderateReview,
} from '../services/review.service.js';
import { parseId } from '../utils/params.js';

// GET /api/bookings/:id/reviews
export async function listForBooking(req, res) {
  res.json({ reviews: await getBookingReviews(req.user, parseId(req.params.id, 'This booking does not exist.')) });
}

// POST /api/bookings/:id/reviews
export async function create(req, res) {
  res.status(201).json({ review: await createReview(req.user, parseId(req.params.id, 'This booking does not exist.'), req.body) });
}

// GET /api/equipment/:id/reviews (public)
export async function listForListing(req, res) {
  const equipmentId = parseId(req.params.id, 'This listing does not exist or is no longer available.');
  res.json({ reviews: await getListingReviews(req.user, equipmentId, req.validatedQuery) });
}

// GET /api/admin/reviews
export async function listForModeration(req, res) {
  res.json(await listReviewsForModeration(req.validatedQuery));
}

// POST /api/admin/reviews/:id/moderation
export async function moderate(req, res) {
  res.json({ review: await moderateReview(req.user, parseId(req.params.id, 'This review does not exist.'), req.body) });
}
