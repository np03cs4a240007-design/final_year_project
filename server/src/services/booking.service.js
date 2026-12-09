// Booking requests and their lifecycle.
//
// STATUS TRANSITIONS (anything else is rejected with 409 INVALID_TRANSITION)
//   (new)    -> pending    renter requests; dates are held until expires_at
//   pending  -> approved   listing owner (re-checks conflicts with confirmed bookings and blocks)
//   pending  -> rejected   listing owner
//   pending  -> cancelled  renter (any time), or administrator (reason required)
//   pending  -> expired    system, once expires_at has passed without a decision
//   approved -> cancelled  renter up to 24 h before pickup; owner before pickup, or after the
//                          period ended without a verified pickup (reason required);
//                          administrator (reason required)
//   approved -> active     pickup verified in person by QR (services/handover.service.js)
//   active   -> returned   return verified in person by QR (services/handover.service.js)
//   returned -> completed  system, once the payment records are settled (services/completion.service.js)
//
// CONCURRENCY
//   Every write locks the equipment row first (SELECT ... FOR UPDATE OF e), then the booking
//   row. All requests for one item are therefore serialised, and the overlap check (a locking
//   read) always sees the latest committed bookings. The equipment-then-booking lock order is
//   the same everywhere, which avoids deadlocks between these operations.
import { randomInt } from 'node:crypto';
import { pool } from '../db/pool.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';
import { chargedDays } from '../utils/dates.js';
import { publicUploadUrl } from '../utils/imageFiles.js';
import { fromPaisa, rentalQuote, toPaisa } from '../utils/money.js';
import { findConflicts, pendingExpiry, publicPeriods } from './availability.service.js';
import { COVER_IMAGE_SQL, approxLocation, bookability } from './equipment.service.js';
import { conditionHistory } from './condition.service.js';
import { handoverSummary } from './handover.service.js';
import { cancelOpenRecords, createPaymentRecords, paymentSummary } from './payment.service.js';

export const RENTER_CANCELLATION_CUTOFF_HOURS = 24;
const HOUR_MS = 3_600_000;
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I confusion
const CONTACT_VISIBLE_STATUSES = new Set(['approved', 'active', 'returned', 'completed']);
const EXPIRY_NOTE = 'The owner did not respond before the request expired.';

const LISTING_FOR_BOOKING_SQL = `
  SELECT e.id, e.owner_id, e.title, e.status, e.rental_rate, e.pricing_unit, e.deposit_amount,
         e.min_rental_days, e.max_rental_days, u.account_status AS owner_account_status
    FROM equipment e JOIN users u ON u.id = e.owner_id
   WHERE e.id = ?
     FOR UPDATE OF e`;

// ---------------------------------------------------------------- errors

const notFound = () => new AppError(404, 'BOOKING_NOT_FOUND', 'This booking does not exist.');

function invalidTransition(status, action) {
  return new AppError(409, 'INVALID_TRANSITION', `This booking is ${status}, so it cannot be ${action}.`);
}

function conflictError(conflicts, message) {
  return new AppError(409, 'BOOKING_CONFLICT', message, [{ field: 'startAt', message }], { conflicts: publicPeriods(conflicts) });
}

function reasonRequired(message) {
  return new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', [{ field: 'reason', message }]);
}

// ---------------------------------------------------------------- helpers

function newReference() {
  let reference = 'ES-';
  for (let i = 0; i < 7; i += 1) reference += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  return reference;
}

async function recordTransition(conn, bookingId, from, to, userId, note) {
  await conn.query(
    'INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by, note) VALUES (?, ?, ?, ?, ?)',
    [bookingId, from, to, userId, note ?? null],
  );
}

// Changes status only if it is still what we read under the lock (a second safety net).
async function changeStatus(conn, booking, toStatus, userId, note, { ownerNote } = {}) {
  const sets = ['status = ?'];
  const params = [toStatus];
  if (ownerNote !== undefined) {
    sets.push('owner_note = ?');
    params.push(ownerNote);
  }
  const [result] = await conn.query(`UPDATE bookings SET ${sets.join(', ')} WHERE id = ? AND status = ?`, [...params, booking.id, booking.status]);
  if (result.affectedRows !== 1) {
    throw new AppError(409, 'BOOKING_CHANGED', 'This booking was just changed by someone else. Refresh and try again.');
  }
  await recordTransition(conn, booking.id, booking.status, toStatus, userId, note);
}

function isStalePending(booking, now = Date.now()) {
  return booking.status === 'pending' && booking.expires_at.getTime() <= now;
}

// Marks pending requests whose decision deadline has passed as expired.
export async function expireStalePending(conn, { equipmentId = null } = {}) {
  const [rows] = await conn.query(
    `SELECT id FROM bookings WHERE status = 'pending' AND expires_at <= UTC_TIMESTAMP(3)
     ${equipmentId ? 'AND equipment_id = ?' : ''} ORDER BY id FOR UPDATE`,
    equipmentId ? [equipmentId] : [],
  );
  if (rows.length === 0) return 0;
  const ids = rows.map((row) => row.id);
  await conn.query("UPDATE bookings SET status = 'expired' WHERE id IN (?) AND status = 'pending'", [ids]);
  await conn.query(
    'INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by, note) VALUES ?',
    [ids.map((id) => [id, 'pending', 'expired', null, EXPIRY_NOTE])],
  );
  return ids.length;
}

// Best-effort sweep before listing bookings; a lock clash only delays it to the next read.
async function sweepExpired() {
  try {
    await withTransaction((conn) => expireStalePending(conn));
  } catch (error) {
    if (error.code !== 'ER_LOCK_DEADLOCK' && error.code !== 'ER_LOCK_WAIT_TIMEOUT') throw error;
  }
}

// Locks the equipment row, then the booking row (the global lock order).
async function lockBooking(conn, bookingId) {
  const [refs] = await conn.query('SELECT equipment_id FROM bookings WHERE id = ?', [bookingId]);
  if (refs.length === 0) throw notFound();
  const [[listing]] = await conn.query(LISTING_FOR_BOOKING_SQL, [refs[0].equipment_id]);
  const [[booking]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [bookingId]);
  return { booking, listing };
}

// The viewer's relationship to a booking: 'renter', 'owner', 'admin' or null.
function partyRole(user, renterId, ownerId) {
  if (user.id === renterId) return 'renter';
  if (user.id === ownerId) return 'owner';
  if (user.role === 'admin') return 'admin';
  return null;
}

async function writeAuditLog(conn, adminId, action, bookingId, reason, details) {
  await conn.query(
    `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, reason, details)
     VALUES (?, ?, 'booking', ?, ?, ?)`,
    [adminId, action, bookingId, reason, JSON.stringify(details)],
  );
}

// ---------------------------------------------------------------- permitted actions

// The actions the viewer may take right now. The API enforces the same rules on each action;
// this list lets the UI show only buttons that will work.
export function allowedActions(booking, viewerRole, now = Date.now()) {
  const actions = [];
  const livePending = booking.status === 'pending' && new Date(booking.expires_at).getTime() > now;
  const startsIn = new Date(booking.start_at).getTime() - now;

  if (viewerRole === 'owner' && livePending) actions.push('approve', 'reject');
  if (viewerRole === 'renter') {
    if (livePending || (booking.status === 'approved' && startsIn >= RENTER_CANCELLATION_CUTOFF_HOURS * HOUR_MS)) actions.push('cancel');
  }
  // Owners cancel before the start, or close a booking whose period ended without a pickup.
  const endedWithoutPickup = booking.status === 'approved' && new Date(booking.end_at).getTime() <= now;
  if (viewerRole === 'owner' && booking.status === 'approved' && (startsIn > 0 || endedWithoutPickup)) actions.push('cancel');
  if (viewerRole === 'admin' && (livePending || booking.status === 'approved')) actions.push('cancel');
  return actions;
}

// ---------------------------------------------------------------- mapping

function effectiveStatus(row) {
  return isStalePending(row) ? 'expired' : row.status;
}

function pricing(row) {
  return {
    pricingUnit: 'day',
    dailyRate: row.daily_rate,
    rentalDays: row.rental_days,
    rentalAmount: row.rental_amount,
    depositAmount: row.deposit_amount,
    totalDue: fromPaisa(toPaisa(row.rental_amount) + toPaisa(row.deposit_amount)),
  };
}

function mapSummary(row, viewerRole) {
  const status = effectiveStatus(row);
  return {
    id: row.id,
    reference: row.booking_reference,
    status,
    startAt: row.start_at,
    endAt: row.end_at,
    rentalDays: row.rental_days,
    pricing: pricing(row),
    equipment: {
      id: row.equipment_id,
      title: row.title,
      coverImage: row.cover_path ? { url: publicUploadUrl(row.cover_path) } : null,
      location: { city: row.location_city, area: row.location_area },
    },
    renter: { id: row.renter_id, fullName: row.renter_name },
    owner: { id: row.owner_id, fullName: row.owner_name },
    expiresAt: status === 'pending' ? row.expires_at : null,
    createdAt: row.created_at,
    viewerRole,
    allowedActions: allowedActions({ ...row, status }, viewerRole),
  };
}

const BOOKING_SELECT_SQL = `
  SELECT b.*, e.title, e.owner_id, e.location_city, e.location_area, e.pickup_instructions,
         e.approx_latitude, e.approx_longitude,
         ${COVER_IMAGE_SQL} AS cover_path,
         rp.full_name AS renter_name, rp.city AS renter_city, rp.phone AS renter_phone, ru.email AS renter_email,
         op.full_name AS owner_name, op.city AS owner_city, op.phone AS owner_phone, ou.email AS owner_email
    FROM bookings b
    JOIN equipment e ON e.id = b.equipment_id
    JOIN users ru ON ru.id = b.renter_id
    JOIN user_profiles rp ON rp.user_id = b.renter_id
    JOIN users ou ON ou.id = e.owner_id
    JOIN user_profiles op ON op.user_id = e.owner_id`;

// ---------------------------------------------------------------- reads

export async function getBookingDetails(bookingId, viewer) {
  const [rows] = await pool.query(`${BOOKING_SELECT_SQL} WHERE b.id = ?`, [bookingId]);
  const row = rows[0];
  const viewerRole = row ? partyRole(viewer, row.renter_id, row.owner_id) : null;
  if (!row || !viewerRole) throw notFound(); // non-parties cannot even learn it exists

  const [history] = await pool.query(
    `SELECT h.from_status, h.to_status, h.changed_by, h.note, h.created_at
       FROM booking_status_history h WHERE h.booking_id = ? ORDER BY h.created_at, h.id`,
    [bookingId],
  );

  const details = mapSummary(row, viewerRole);
  const shareContact = CONTACT_VISIBLE_STATUSES.has(details.status);
  // Contact details and pickup instructions are shared only between the two parties of a
  // confirmed booking (and administrators).
  const contact = (prefix) => (shareContact ? { email: row[`${prefix}_email`], phone: row[`${prefix}_phone`] } : {});
  details.renter = { ...details.renter, city: row.renter_city, ...contact('renter') };
  details.owner = { ...details.owner, city: row.owner_city, ...contact('owner') };
  details.pickupInstructions = shareContact ? row.pickup_instructions : null;
  // The pickup point agreed at approval (b.pickup_*). Before that, only the public approximate area.
  details.approxLocation = approxLocation(row);
  details.pickup = shareContact
    ? {
      point: row.pickup_latitude === null ? null : { latitude: Number(row.pickup_latitude), longitude: Number(row.pickup_longitude) },
      address: row.pickup_address ?? null,
    }
    : null;
  details.renterNote = row.renter_note;
  details.ownerNote = row.owner_note;
  details.updatedAt = row.updated_at;
  details.cancellationDeadline = details.status === 'approved'
    ? new Date(row.start_at.getTime() - RENTER_CANCELLATION_CUTOFF_HOURS * HOUR_MS)
    : null;
  details.history = history.map((entry) => ({
    kind: 'status',
    fromStatus: entry.from_status,
    toStatus: entry.to_status,
    by: entry.changed_by === null ? 'system'
      : entry.changed_by === row.renter_id ? 'renter'
        : entry.changed_by === row.owner_id ? 'owner' : 'administrator',
    note: entry.note,
    at: entry.created_at,
  }));
  if (isStalePending(row)) {
    details.history.push({ kind: 'status', fromStatus: 'pending', toStatus: 'expired', by: 'system', note: EXPIRY_NOTE, at: row.expires_at });
  }
  // Condition reports and corrections appear in the same timeline (by role, never by user id).
  details.history.push(...await conditionHistory(pool, bookingId));
  details.history.sort((a, b) => a.at - b.at);
  details.paymentSummary = await paymentSummary(pool, bookingId);
  details.handover = await handoverSummary(pool, { ...row, status: details.status }, viewerRole);
  return details;
}

async function listBookings(whereSql, params, viewer, statusFilter) {
  await sweepExpired();
  const statusSql = statusFilter ? 'AND b.status = ?' : '';
  const [rows] = await pool.query(
    `${BOOKING_SELECT_SQL} WHERE ${whereSql} ${statusSql} ORDER BY b.start_at DESC, b.id DESC`,
    statusFilter ? [...params, statusFilter] : params,
  );
  const items = rows.map((row) => mapSummary(row, partyRole(viewer, row.renter_id, row.owner_id)));

  // Payment status for every listed booking, fetched in one query.
  if (items.length > 0) {
    const [records] = await pool.query(
      'SELECT booking_id, component, status, renter_acknowledgement FROM payment_records WHERE booking_id IN (?)',
      [items.map((item) => item.id)],
    );
    for (const item of items) {
      const pick = (component) => {
        const record = records.find((r) => r.booking_id === item.id && r.component === component);
        return record ? { status: record.status, renterAcknowledgement: record.renter_acknowledgement } : null;
      };
      item.paymentSummary = { rentalFee: pick('rental_fee'), deposit: pick('security_deposit') };
    }
  }

  const counts = {};
  for (const item of items) counts[item.status] = (counts[item.status] ?? 0) + 1;
  return { items, counts };
}

export function listRenterBookings(renter, statusFilter) {
  return listBookings('b.renter_id = ?', [renter.id], renter, statusFilter);
}

export function listOwnerBookings(owner, statusFilter) {
  return listBookings('e.owner_id = ?', [owner.id], owner, statusFilter);
}

// ---------------------------------------------------------------- create

export async function createBooking(renter, { equipmentId, startAt, endAt, renterNote }) {
  const bookingId = await withTransaction(async (conn) => {
    // 1. Lock the equipment row: concurrent requests for this item now wait their turn.
    const [[listing]] = await conn.query(LISTING_FOR_BOOKING_SQL, [equipmentId]);
    if (!listing) throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist or is no longer available.');
    if (listing.owner_id === renter.id) throw new AppError(403, 'OWN_LISTING', 'You cannot book your own equipment.');

    const state = bookability(listing.status, listing.owner_account_status);
    if (!state.allowed) throw new AppError(409, 'LISTING_NOT_BOOKABLE', state.reason);

    // 2. Rental length rules of the listing.
    const days = chargedDays(startAt, endAt);
    if (days < listing.min_rental_days || days > listing.max_rental_days) {
      const message = days < listing.min_rental_days
        ? `This item must be rented for at least ${listing.min_rental_days} day${listing.min_rental_days === 1 ? '' : 's'}.`
        : `This item can be rented for at most ${listing.max_rental_days} days.`;
      throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', [{ field: 'endAt', message }]);
    }

    // 3. Release expired holds, then check for overlaps with locking reads.
    await expireStalePending(conn, { equipmentId });
    const conflicts = await findConflicts(conn, equipmentId, startAt, endAt, { lock: true });
    if (conflicts.length > 0) {
      throw conflictError(conflicts, 'This equipment is already booked or unavailable for part of that period. Choose different times.');
    }

    // 4. Price and deposit come from the stored listing, never from the request, and are
    //    stored as a snapshot so later listing edits don't change this booking.
    const quote = rentalQuote({ rentalRate: listing.rental_rate, depositAmount: listing.deposit_amount, pricingUnit: listing.pricing_unit }, days);
    const expiresAt = pendingExpiry(new Date(), startAt);

    for (let attempt = 1; ; attempt += 1) {
      try {
        const [result] = await conn.query(
          `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                                 daily_rate, rental_amount, deposit_amount, status, expires_at, renter_note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
          [newReference(), equipmentId, renter.id, startAt, endAt, days, listing.rental_rate,
            quote.rentalAmount, quote.depositAmount, expiresAt, renterNote ?? null],
        );
        await recordTransition(conn, result.insertId, null, 'pending', renter.id, null);
        return result.insertId;
      } catch (error) {
        // A reference collision is astronomically rare; try a new one a few times.
        if (error.code === 'ER_DUP_ENTRY' && error.message.includes('uq_bookings_reference') && attempt < 5) continue;
        throw error;
      }
    }
  });
  return getBookingDetails(bookingId, renter);
}

// ---------------------------------------------------------------- owner decisions

async function expireIfStale(conn, booking) {
  if (!isStalePending(booking)) return false;
  await changeStatus(conn, booking, 'expired', null, EXPIRY_NOTE);
  return true;
}

const expiredError = () => new AppError(409, 'BOOKING_EXPIRED', 'This request expired before it was answered, so it can no longer be changed.');

function assertDecider(user, booking, listing) {
  if (booking.renter_id === user.id && listing.owner_id === user.id) {
    throw new AppError(403, 'SELF_APPROVAL', 'You cannot decide on a booking request you made yourself.');
  }
  const role = partyRole(user, booking.renter_id, listing.owner_id);
  if (!role) throw notFound();
  if (role !== 'owner') throw new AppError(403, 'NOT_LISTING_OWNER', 'Only the owner of this equipment can approve or reject requests.');
}

export async function approveBooking(user, bookingId, { note }) {
  const outcome = await withTransaction(async (conn) => {
    const { booking, listing } = await lockBooking(conn, bookingId);
    assertDecider(user, booking, listing);
    if (await expireIfStale(conn, booking)) return 'expired'; // committed, then reported
    if (booking.status !== 'pending') throw invalidTransition(booking.status, 'approved');

    const state = bookability(listing.status, listing.owner_account_status);
    if (!state.allowed) throw new AppError(409, 'LISTING_NOT_BOOKABLE', state.reason);

    // Re-check under the lock: no confirmed booking or owner block may overlap.
    const conflicts = await findConflicts(conn, listing.id, booking.start_at, booking.end_at, {
      lock: true, excludeBookingId: booking.id, confirmedOnly: true,
    });
    if (conflicts.length > 0) {
      throw conflictError(conflicts, 'Another confirmed booking or a blocked period now overlaps this request, so it cannot be approved.');
    }

    await changeStatus(conn, booking, 'approved', user.id, note, note ? { ownerNote: note } : {});
    // Snapshot of the pickup point and address the renter is agreeing to (the listing row is locked).
    await conn.query(
      `UPDATE bookings b JOIN equipment e ON e.id = b.equipment_id
          SET b.pickup_latitude = e.pickup_latitude, b.pickup_longitude = e.pickup_longitude, b.pickup_address = e.pickup_address
        WHERE b.id = ?`,
      [booking.id],
    );
    // The approved booking now owes its rental fee and deposit: create those records in the
    // same transaction, with the amounts taken from the booking's snapshot.
    await createPaymentRecords(conn, booking);
    return 'approved';
  });
  if (outcome === 'expired') throw expiredError();
  return getBookingDetails(bookingId, user);
}

export async function rejectBooking(user, bookingId, { reason }) {
  const outcome = await withTransaction(async (conn) => {
    const { booking, listing } = await lockBooking(conn, bookingId);
    assertDecider(user, booking, listing);
    if (await expireIfStale(conn, booking)) return 'expired';
    if (booking.status !== 'pending') throw invalidTransition(booking.status, 'rejected');
    await changeStatus(conn, booking, 'rejected', user.id, reason, reason ? { ownerNote: reason } : {});
    return 'rejected';
  });
  if (outcome === 'expired') throw expiredError();
  return getBookingDetails(bookingId, user);
}

// ---------------------------------------------------------------- cancellation

export async function cancelBooking(user, bookingId, { reason }) {
  const outcome = await withTransaction(async (conn) => {
    const { booking, listing } = await lockBooking(conn, bookingId);
    const role = partyRole(user, booking.renter_id, listing.owner_id);
    if (!role) throw notFound();
    if (await expireIfStale(conn, booking)) return 'expired';

    const now = Date.now();
    const startsIn = booking.start_at.getTime() - now;

    if (role === 'renter') {
      if (booking.status === 'approved' && startsIn < RENTER_CANCELLATION_CUTOFF_HOURS * HOUR_MS) {
        throw new AppError(409, 'CANCELLATION_WINDOW_CLOSED',
          `Confirmed bookings can be cancelled up to ${RENTER_CANCELLATION_CUTOFF_HOURS} hours before pickup. Contact the owner instead.`);
      }
      if (booking.status !== 'pending' && booking.status !== 'approved') throw invalidTransition(booking.status, 'cancelled');
    } else if (role === 'owner') {
      if (booking.status === 'pending') throw new AppError(409, 'USE_REJECT', 'Reject the request instead of cancelling it.');
      if (booking.status !== 'approved') throw invalidTransition(booking.status, 'cancelled');
      // While the period is running, the pickup may still happen. Once it has ended without a
      // verified pickup (still 'approved'), the owner may close it as not collected.
      if (startsIn <= 0 && booking.end_at.getTime() > now) {
        throw new AppError(409, 'RENTAL_STARTED', 'The rental period has already started, so it cannot be cancelled here. If the renter never collects it, you can close it once the period has ended.');
      }
      if (!reason) throw reasonRequired('Tell the renter why you are cancelling.');
    } else {
      if (booking.status !== 'pending' && booking.status !== 'approved') throw invalidTransition(booking.status, 'cancelled');
      if (!reason) throw reasonRequired('Give a reason. It is recorded in the audit log.');
      await writeAuditLog(conn, user.id, 'booking.cancel', booking.id, reason, { from: booking.status });
    }

    await changeStatus(conn, booking, 'cancelled', user.id, reason);
    // Unpaid records are cancelled too; recorded money (fee paid, deposit held) stays so
    // the owner can record its refund or return.
    await cancelOpenRecords(conn, booking.id);
    return 'cancelled';
  });
  if (outcome === 'expired') throw expiredError();
  return getBookingDetails(bookingId, user);
}
