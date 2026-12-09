// The single definition of "is this equipment free for [start, end)?".
// Search, the availability check, booking creation and approval all use these helpers,
// so the rules cannot drift apart.
//
// BLOCKING POLICY
//   approved, active          always hold the equipment for their period
//   pending                   holds it until expires_at (owner decision deadline)
//   rejected, cancelled, expired, returned, completed  never block
//   equipment_blocked_dates   owner blocks of whole Nepal calendar days
//
// INTERVALS are half-open [start, end): a.start < b.end AND a.end > b.start.
import { addDays, nepalDateOf, nepalMidnightUtc } from '../utils/dates.js';

export const PENDING_HOLD_HOURS = 48;

// SQL condition for "this booking currently blocks availability" (alias = bookings alias).
export function blockingBookingSql(alias) {
  return `(${alias}.status IN ('approved', 'active') OR (${alias}.status = 'pending' AND ${alias}.expires_at > UTC_TIMESTAMP(3)))`;
}

const CONFIRMED_ONLY_SQL = (alias) => `${alias}.status IN ('approved', 'active')`;

// Returns every booking or owner block overlapping [start, end) for one item.
// Options:
//   lock             use locking reads (inside a transaction that already locked the equipment row)
//   excludeBookingId ignore this booking (when re-checking it for approval)
//   confirmedOnly    only approved/active bookings block (used at approval time)
export async function findConflicts(db, equipmentId, start, end, { lock = false, excludeBookingId = null, confirmedOnly = false } = {}) {
  const lockSql = lock ? 'FOR UPDATE' : '';
  const statusSql = confirmedOnly ? CONFIRMED_ONLY_SQL('b') : blockingBookingSql('b');
  const bookingParams = [equipmentId, end, start];
  let excludeSql = '';
  if (excludeBookingId) {
    excludeSql = 'AND b.id <> ?';
    bookingParams.push(excludeBookingId);
  }

  const [bookings] = await db.query(
    `SELECT b.id, b.start_at, b.end_at FROM bookings b
      WHERE b.equipment_id = ? AND ${statusSql} AND b.start_at < ? AND b.end_at > ? ${excludeSql}
      ORDER BY b.start_at ${lockSql}`,
    bookingParams,
  );

  // A block on calendar days [s, e] covers [s 00:00, e+1 00:00) Nepal time. It overlaps the
  // request when it includes any Nepal day from the start day to the day containing end - 1 ms.
  const firstDay = nepalDateOf(start);
  const lastDay = nepalDateOf(new Date(end.getTime() - 1));
  const [blocks] = await db.query(
    `SELECT start_date, end_date FROM equipment_blocked_dates
      WHERE equipment_id = ? AND start_date <= ? AND end_date >= ?
      ORDER BY start_date ${lockSql}`,
    [equipmentId, lastDay, firstDay],
  );

  return [
    ...bookings.map((row) => ({ type: 'booking', startAt: row.start_at, endAt: row.end_at })),
    ...blocks.map((row) => ({ type: 'blocked', startAt: nepalMidnightUtc(row.start_date), endAt: nepalMidnightUtc(addDays(row.end_date, 1)) })),
  ].sort((a, b) => a.startAt - b.startAt);
}

// Public representation of conflicts: periods only, never owner notes or booking ids.
export function publicPeriods(conflicts) {
  return conflicts.map((period) => ({ startAt: period.startAt.toISOString(), endAt: period.endAt.toISOString() }));
}

// When a pending request stops holding the dates.
export function pendingExpiry(now, startAt) {
  return new Date(Math.min(now.getTime() + PENDING_HOLD_HOURS * 3_600_000, startAt.getTime()));
}
