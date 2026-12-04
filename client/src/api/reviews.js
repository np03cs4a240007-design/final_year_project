import { apiRequest } from './client.js';

// This booking's reviews and what the viewer may still write: { eligibility, reviews, ... }.
export async function getBookingReviews(bookingId, { signal } = {}) {
  const data = await apiRequest(`/bookings/${encodeURIComponent(bookingId)}/reviews`, { signal });
  return data.reviews;
}

// review: { subject: 'equipment' | 'owner', rating: 1-5, comment? }
export async function createReview(bookingId, review) {
  const data = await apiRequest(`/bookings/${encodeURIComponent(bookingId)}/reviews`, { method: 'POST', body: review });
  return data.review;
}

// Public: { equipmentRating, ownerRating, items, page, totalPages, total, hiddenCount }.
export async function getListingReviews(equipmentId, { page = 1, signal } = {}) {
  const data = await apiRequest(`/equipment/${encodeURIComponent(equipmentId)}/reviews?page=${page}`, { signal });
  return data.reviews;
}

// Administrators.
export function listReviewsForModeration({ status, page = 1, signal } = {}) {
  const query = new URLSearchParams({ page: String(page), ...(status ? { status } : {}) });
  return apiRequest(`/admin/reviews?${query}`, { signal });
}

export async function moderateReview(reviewId, action, reason) {
  const data = await apiRequest(`/admin/reviews/${reviewId}/moderation`, { method: 'POST', body: { action, reason } });
  return data.review;
}
