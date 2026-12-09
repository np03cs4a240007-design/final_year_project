// Ratings and reviews tied to genuine completed rentals.
//
// MODEL
//   Only the renter of a booking that is 'completed' (returned by QR and payment records
//   settled) may review, within REVIEW_WINDOW_DAYS of completion. A booking allows two
//   review types, each at most once:
//     equipment  how the item itself was (shown on the listing, averaged per listing)
//     owner      how the owner was to rent from (averaged across all of the owner's listings)
//   Each has a whole-number rating from 1 to 5 and an optional comment.
//
// INTEGRITY
//   - Reviews are never edited or deleted. The only change is moderation by an
//     administrator: hide or restore, with a reason, recorded in review_moderation_events and
//     admin_audit_logs. The rating and comment stay as written.
//   - Creating a review only inserts into `reviews`; it never touches the booking, its
//     status history or its payment records.
//   - Averages and counts are computed from stored published reviews (utils/ratings.js).
//   - Public review lists show the reviewer as "First L." and never an email or user id.
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';
import { formatNepalTime } from '../utils/dates.js';
import { ratingSummary } from '../utils/ratings.js';

export const REVIEW_SUBJECTS = ['equipment', 'owner'];
const DAY_MS = 86_400_000;
const SUBJECT_WORDS = { equipment: 'the equipment', owner: 'the owner' };

const notFound = () => new AppError(404, 'BOOKING_NOT_FOUND', 'This booking does not exist.');

// 'Suman Bahadur Shrestha' -> 'Suman S.'
export function publicName(fullName) {
  const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'EquipShare renter';
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts.at(-1)[0].toUpperCase()}.`;
}

// ---------------------------------------------------------------- reads

async function loadBooking(db, bookingId, { lock = false } = {}) {
  const [[booking]] = await db.query(
    `SELECT b.id, b.booking_reference, b.equipment_id, b.renter_id, b.status, b.start_at, e.owner_id,
            (SELECT MAX(h.created_at) FROM booking_status_history h WHERE h.booking_id = b.id AND h.to_status = 'completed') AS completed_at
       FROM bookings b JOIN equipment e ON e.id = b.equipment_id
      WHERE b.id = ? ${lock ? 'FOR SHARE OF b' : ''}`,
    [bookingId],
  );
  return booking ?? null;
}

function partyRole(user, booking) {
  if (user.id === booking.renter_id) return 'renter';
  if (user.id === booking.owner_id) return 'owner';
  if (user.role === 'admin') return 'admin';
  return null;
}

async function databaseNow(db) {
  const [[row]] = await db.query('SELECT UTC_TIMESTAMP(3) AS now');
  return row.now;
}

// Why this user may or may not review this booking now: null when allowed, else an AppError.
function refusal(user, booking, role, now) {
  if (booking.renter_id === booking.owner_id || (role === 'owner' && user.id === booking.owner_id)) {
    return new AppError(403, 'OWN_LISTING', 'You cannot review your own listing or yourself as its owner.');
  }
  if (role !== 'renter') {
    return new AppError(403, 'REVIEW_RENTER_ONLY', 'Only the renter who completed this rental can review it.');
  }
  if (booking.status !== 'completed') {
    const closed = ['rejected', 'cancelled', 'expired'].includes(booking.status);
    return new AppError(409, 'BOOKING_NOT_COMPLETED', closed
      ? `This booking was ${booking.status}, so there is no completed rental to review.`
      : 'Reviews open once the rental is completed: returned by QR handover, with the payment records settled.');
  }
  const closesAt = new Date((booking.completed_at ?? now).getTime() + env.reviewWindowDays * DAY_MS);
  if (now >= closesAt) {
    return new AppError(409, 'REVIEW_WINDOW_CLOSED', `Reviews for this rental could be written until ${formatNepalTime(closesAt)}, ${env.reviewWindowDays} days after it was completed.`);
  }
  return null;
}

function reviewExists(subject) {
  return new AppError(409, 'REVIEW_EXISTS', `You have already reviewed ${SUBJECT_WORDS[subject]} for this rental. Reviews cannot be changed or replaced.`);
}

const REVIEW_SELECT_SQL = `
  SELECT r.*, p.full_name AS reviewer_name, b.booking_reference, b.start_at, e.title AS equipment_title,
         (SELECT m.reason FROM review_moderation_events m WHERE m.review_id = r.id ORDER BY m.id DESC LIMIT 1) AS last_reason,
         (SELECT m.created_at FROM review_moderation_events m WHERE m.review_id = r.id ORDER BY m.id DESC LIMIT 1) AS last_moderated_at
    FROM reviews r
    JOIN user_profiles p ON p.user_id = r.reviewer_id
    JOIN bookings b ON b.id = r.booking_id
    JOIN equipment e ON e.id = r.equipment_id`;

// What the booking's renter, owner and administrators see (including moderation state).
function mapForParticipants(row) {
  return {
    id: row.id,
    subject: row.subject,
    rating: row.rating,
    comment: row.comment,
    status: row.status,
    createdAt: row.created_at,
    reviewer: { publicName: publicName(row.reviewer_name) },
    moderation: row.status === 'hidden' ? { hiddenAt: row.last_moderated_at, reason: row.last_reason } : null,
  };
}

// What anyone may see on a listing (published reviews only).
function mapPublic(row) {
  return {
    id: row.id,
    subject: row.subject,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.created_at,
    reviewer: { publicName: publicName(row.reviewer_name) },
    // The review is attached to a real completed booking; this is when that rental began.
    rentalStartedAt: row.start_at,
  };
}

// GET /bookings/:id/reviews: this booking's reviews and what the viewer may still write.
export async function getBookingReviews(user, bookingId) {
  const booking = await loadBooking(pool, bookingId);
  const role = booking ? partyRole(user, booking) : null;
  if (!role) throw notFound();
  const [rows] = await pool.query(`${REVIEW_SELECT_SQL} WHERE r.booking_id = ? ORDER BY r.id`, [booking.id]);
  const now = await databaseNow(pool);
  const blocked = refusal(user, booking, role, now);

  const eligibility = {};
  for (const subject of REVIEW_SUBJECTS) {
    const existing = rows.find((row) => row.subject === subject && row.reviewer_id === user.id);
    const reason = blocked ?? (existing ? reviewExists(subject) : null);
    eligibility[subject] = { canReview: !reason, code: reason?.code ?? null, reason: reason?.message ?? null };
  }
  return {
    bookingId: booking.id,
    bookingStatus: booking.status,
    viewerRole: role,
    reviewWindowClosesAt: booking.completed_at ? new Date(booking.completed_at.getTime() + env.reviewWindowDays * DAY_MS) : null,
    eligibility,
    reviews: rows.map(mapForParticipants),
  };
}

// GET /equipment/:id/reviews: public, for listings the viewer may see.
export async function getListingReviews(viewer, equipmentId, { page = 1, pageSize = 10 } = {}) {
  const [[listing]] = await pool.query(
    `SELECT e.id, e.owner_id, e.status, u.account_status FROM equipment e JOIN users u ON u.id = e.owner_id WHERE e.id = ?`,
    [equipmentId],
  );
  const canManage = Boolean(listing) && (viewer?.role === 'admin' || viewer?.id === listing.owner_id);
  if (!listing || ((listing.status !== 'active' || listing.account_status !== 'active') && !canManage)) {
    throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist or is no longer available.');
  }

  const [[{ total }]] = await pool.query("SELECT COUNT(*) AS total FROM reviews WHERE equipment_id = ? AND status = 'published'", [equipmentId]);
  const [[{ hidden }]] = await pool.query("SELECT COUNT(*) AS hidden FROM reviews WHERE equipment_id = ? AND status = 'hidden'", [equipmentId]);
  const [rows] = await pool.query(
    `${REVIEW_SELECT_SQL} WHERE r.equipment_id = ? AND r.status = 'published' ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [equipmentId, pageSize, (page - 1) * pageSize],
  );
  return {
    equipmentId: listing.id,
    equipmentRating: await ratingSummary(pool, { equipmentId: listing.id, subject: 'equipment' }),
    ownerRating: await ratingSummary(pool, { ownerId: listing.owner_id, subject: 'owner' }),
    items: rows.map(mapPublic),
    page,
    pageSize,
    total: Number(total),
    totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)),
    // Reviews on this listing hidden by moderators: not shown and not counted in averages.
    hiddenCount: Number(hidden),
  };
}

// ---------------------------------------------------------------- create

// POST /bookings/:id/reviews. input: { subject, rating, comment? }.
export async function createReview(user, bookingId, input) {
  const reviewId = await withTransaction(async (conn) => {
    // A shared lock: the booking cannot change status while the review is checked and saved.
    const booking = await loadBooking(conn, bookingId, { lock: true });
    const role = booking ? partyRole(user, booking) : null;
    if (!role) throw notFound();
    const blocked = refusal(user, booking, role, await databaseNow(conn));
    if (blocked) throw blocked;

    const [existing] = await conn.query(
      'SELECT id FROM reviews WHERE booking_id = ? AND reviewer_id = ? AND subject = ? FOR UPDATE',
      [booking.id, user.id, input.subject],
    );
    if (existing.length > 0) throw reviewExists(input.subject);
    try {
      const [result] = await conn.query(
        `INSERT INTO reviews (booking_id, equipment_id, owner_id, reviewer_id, subject, rating, comment, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
        [booking.id, booking.equipment_id, booking.owner_id, user.id, input.subject, input.rating, input.comment ?? null],
      );
      return result.insertId;
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw reviewExists(input.subject);
      throw error;
    }
  });
  const [[row]] = await pool.query(`${REVIEW_SELECT_SQL} WHERE r.id = ?`, [reviewId]);
  return mapForParticipants(row);
}

// ---------------------------------------------------------------- moderation (administrators)

function mapForAdmin(row, events = []) {
  return {
    ...mapForParticipants(row),
    reviewer: { id: row.reviewer_id, fullName: row.reviewer_name, publicName: publicName(row.reviewer_name) },
    booking: { id: row.booking_id, reference: row.booking_reference },
    equipment: { id: row.equipment_id, title: row.equipment_title },
    moderationHistory: events.map((event) => ({
      action: event.action, fromStatus: event.from_status, toStatus: event.to_status, reason: event.reason, at: event.created_at,
    })),
  };
}

// GET /admin/reviews?status=&page=
export async function listReviewsForModeration({ status, page = 1, pageSize = 20 }) {
  const where = status ? 'WHERE r.status = ?' : '';
  const params = status ? [status] : [];
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM reviews r ${where}`, params);
  const [rows] = await pool.query(`${REVIEW_SELECT_SQL} ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
  const ids = rows.map((row) => row.id);
  const [events] = ids.length
    ? await pool.query('SELECT * FROM review_moderation_events WHERE review_id IN (?) ORDER BY id', [ids])
    : [[]];
  return {
    items: rows.map((row) => mapForAdmin(row, events.filter((event) => event.review_id === row.id))),
    page, pageSize, total: Number(total), totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)),
  };
}

// POST /admin/reviews/:id/moderation. input: { action: 'hide' | 'restore', reason }.
// Changes only the visibility; the rating and comment are kept exactly as written.
export async function moderateReview(admin, reviewId, { action, reason }) {
  await withTransaction(async (conn) => {
    const [[review]] = await conn.query('SELECT id, status FROM reviews WHERE id = ? FOR UPDATE', [reviewId]);
    if (!review) throw new AppError(404, 'REVIEW_NOT_FOUND', 'This review does not exist.');
    const to = action === 'hide' ? 'hidden' : 'published';
    if (review.status === to) {
      throw new AppError(409, 'REVIEW_ALREADY_IN_STATE', action === 'hide' ? 'This review is already hidden.' : 'This review is already published.');
    }
    await conn.query('UPDATE reviews SET status = ? WHERE id = ? AND status = ?', [to, review.id, review.status]);
    await conn.query(
      `INSERT INTO review_moderation_events (review_id, admin_id, action, from_status, to_status, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
      [review.id, admin.id, action, review.status, to, reason],
    );
    await conn.query(
      `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, reason, details)
       VALUES (?, ?, 'review', ?, ?, ?)`,
      [admin.id, `review.${action}`, review.id, reason, JSON.stringify({ from: review.status, to })],
    );
  });
  const [[row]] = await pool.query(`${REVIEW_SELECT_SQL} WHERE r.id = ?`, [reviewId]);
  const [events] = await pool.query('SELECT * FROM review_moderation_events WHERE review_id = ? ORDER BY id', [reviewId]);
  return mapForAdmin(row, events);
}
