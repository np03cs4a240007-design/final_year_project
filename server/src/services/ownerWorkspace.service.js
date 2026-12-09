// The owner's workspace beyond listings and booking requests:
// - availability: periods the owner marks a listing unavailable (equipment_blocked_dates);
// - payment records: the fee and deposit records of all bookings on the owner's listings.
//
// Rules enforced here:
// - Only the listing's owner manages its blocked dates (administrators do not).
// - A block cannot start in the past, overlap another block, or overlap a confirmed or
//   active booking. Pending requests may overlap: they can then no longer be approved,
//   and the response says how many there are so the owner can decline them.
// - Blocks that have already ended are history and cannot be removed.
// - Lock order matches bookings: equipment row first, then bookings and blocks.
import { pool } from '../db/pool.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';
import { addDays, nepalMidnightUtc, todayInNepal } from '../utils/dates.js';
import { publicUploadUrl } from '../utils/imageFiles.js';

async function lockOwnListing(conn, owner, equipmentId) {
  const [[listing]] = await conn.query('SELECT id, owner_id, title, status FROM equipment WHERE id = ? FOR UPDATE', [equipmentId]);
  if (!listing) throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist.');
  if (listing.owner_id !== owner.id) throw new AppError(403, 'NOT_LISTING_OWNER', 'You can only manage your own listings.');
  return listing;
}

const mapBlock = (row) => ({
  id: row.id,
  startDate: row.start_date,
  endDate: row.end_date,
  reason: row.reason,
  createdAt: row.created_at,
  ended: row.end_date < todayInNepal(),
});

// GET /owner/equipment/:id/blocked-dates -> { listing, blocks, bookings }
// bookings: confirmed or active bookings from today on (dates only), so the owner sees what
// cannot be blocked.
export async function listBlockedDates(owner, equipmentId) {
  const [[listing]] = await pool.query('SELECT id, owner_id, title, status FROM equipment WHERE id = ?', [equipmentId]);
  if (!listing) throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist.');
  if (listing.owner_id !== owner.id) throw new AppError(403, 'NOT_LISTING_OWNER', 'You can only manage your own listings.');
  const [blocks] = await pool.query(
    'SELECT id, start_date, end_date, reason, created_at FROM equipment_blocked_dates WHERE equipment_id = ? ORDER BY start_date DESC, id DESC',
    [equipmentId],
  );
  const [bookings] = await pool.query(
    `SELECT id, booking_reference, status, start_at, end_at FROM bookings
      WHERE equipment_id = ? AND status IN ('approved', 'active') AND end_at > UTC_TIMESTAMP(3) ORDER BY start_at`,
    [equipmentId],
  );
  return {
    listing: { id: listing.id, title: listing.title, status: listing.status },
    blocks: blocks.map(mapBlock),
    bookings: bookings.map((b) => ({ id: b.id, reference: b.booking_reference, status: b.status, startAt: b.start_at, endAt: b.end_at })),
  };
}

// POST /owner/equipment/:id/blocked-dates. input: { startDate, endDate, reason }
export async function addBlockedDates(owner, equipmentId, { startDate, endDate, reason }) {
  const pendingAffected = await withTransaction(async (conn) => {
    await lockOwnListing(conn, owner, equipmentId);
    const [overlapping] = await conn.query(
      'SELECT id, start_date, end_date FROM equipment_blocked_dates WHERE equipment_id = ? AND start_date <= ? AND end_date >= ? FOR UPDATE',
      [equipmentId, endDate, startDate],
    );
    if (overlapping.length > 0) {
      throw new AppError(409, 'BLOCK_OVERLAP', `These dates overlap a period you already blocked (${overlapping[0].start_date} to ${overlapping[0].end_date}).`);
    }
    const from = nepalMidnightUtc(startDate);
    const to = nepalMidnightUtc(addDays(endDate, 1));
    const [booked] = await conn.query(
      `SELECT booking_reference, status FROM bookings WHERE equipment_id = ? AND start_at < ? AND end_at > ?
          AND status IN ('approved', 'active') FOR UPDATE`,
      [equipmentId, to, from],
    );
    if (booked.length > 0) {
      throw new AppError(409, 'BOOKED_DURING_BLOCK',
        `Booking ${booked.map((b) => b.booking_reference).join(', ')} is confirmed for some of these dates. Blocked dates cannot cover a confirmed rental.`);
    }
    await conn.query(
      'INSERT INTO equipment_blocked_dates (equipment_id, start_date, end_date, reason, created_by) VALUES (?, ?, ?, ?, ?)',
      [equipmentId, startDate, endDate, reason ?? null, owner.id],
    );
    const [[{ n }]] = await conn.query(
      `SELECT COUNT(*) AS n FROM bookings WHERE equipment_id = ? AND start_at < ? AND end_at > ?
          AND status = 'pending' AND expires_at > UTC_TIMESTAMP(3)`,
      [equipmentId, to, from],
    );
    return Number(n);
  });
  return { ...(await listBlockedDates(owner, equipmentId)), pendingRequestsAffected: pendingAffected };
}

// DELETE /owner/equipment/:id/blocked-dates/:blockId
export async function removeBlockedDates(owner, equipmentId, blockId) {
  await withTransaction(async (conn) => {
    await lockOwnListing(conn, owner, equipmentId);
    const [[block]] = await conn.query('SELECT id, end_date FROM equipment_blocked_dates WHERE id = ? AND equipment_id = ? FOR UPDATE', [blockId, equipmentId]);
    if (!block) throw new AppError(404, 'BLOCK_NOT_FOUND', 'This blocked period does not exist.');
    if (block.end_date < todayInNepal()) throw new AppError(409, 'BLOCK_ENDED', 'This period has already ended and is kept as history.');
    await conn.query('DELETE FROM equipment_blocked_dates WHERE id = ?', [block.id]);
  });
  return listBlockedDates(owner, equipmentId);
}

// GET /owner/payments?component=&status=&page= : records of bookings on the owner's listings.
export async function listOwnerPaymentRecords(owner, { component, status, page = 1, pageSize = 20 }) {
  const where = ['e.owner_id = ?'];
  const params = [owner.id];
  if (component) { where.push('r.component = ?'); params.push(component); }
  if (status) { where.push('r.status = ?'); params.push(status); }
  const fromSql = `FROM payment_records r JOIN bookings b ON b.id = r.booking_id JOIN equipment e ON e.id = b.equipment_id
                   JOIN user_profiles rp ON rp.user_id = b.renter_id WHERE ${where.join(' AND ')}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${fromSql}`, params);
  const [rows] = await pool.query(
    `SELECT r.id, r.component, r.amount, r.status, r.recording_mode, r.renter_acknowledgement, r.retained_amount, r.updated_at,
            b.id AS booking_id, b.booking_reference, b.status AS booking_status, b.start_at, b.end_at,
            e.id AS equipment_id, e.title, rp.full_name AS renter_name,
            (SELECT i.file_path FROM equipment_images i WHERE i.equipment_id = e.id ORDER BY i.sort_order, i.id LIMIT 1) AS cover_path
       ${fromSql} ORDER BY r.updated_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  const totalCount = Number(total);
  return {
    items: rows.map((row) => ({
      id: row.id,
      component: row.component,
      amount: row.amount,
      status: row.status,
      recordingMode: row.recording_mode,
      renterAcknowledgement: row.renter_acknowledgement,
      retainedAmount: row.retained_amount,
      updatedAt: row.updated_at,
      booking: { id: row.booking_id, reference: row.booking_reference, status: row.booking_status, startAt: row.start_at, endAt: row.end_at },
      equipment: { id: row.equipment_id, title: row.title, coverImage: row.cover_path ? { url: publicUploadUrl(row.cover_path) } : null },
      renter: { fullName: row.renter_name },
    })),
    page, pageSize, total: totalCount, totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
  };
}
