// Problem reports by renters and owners, and their handling by administrators.
//
// WHO MAY REPORT WHAT (checked against the database; administrators do not file reports)
//   booking    a booking the reporter is part of; the other party is recorded as related user
//   equipment  a listing that is public, or that the reporter has booked; not their own
//   user       someone the reporter has a booking with (prevents reports about strangers)
//   A reporter cannot report themselves and cannot open a second report on the same target
//   while one is still open or under review.
//
// HANDLING
//   Administrators review reports and change their status with a note:
//     open -> under_review | resolved | dismissed;  under_review -> resolved | dismissed
//     resolved | dismissed -> under_review (reopen)
//   A note may also be added without a status change while a report is open or under review.
//   Every change is a report_events row and an admin_audit_logs entry. The note that
//   resolves or dismisses a report is shown to the reporter; other notes are internal.
//   Nothing is decided automatically: administrators act through the normal tools.
import { pool } from '../db/pool.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';

export const REPORT_CATEGORIES = ['damage', 'no_show', 'late_return', 'misleading_listing', 'payment_issue', 'conduct', 'other'];
export const REPORT_STATUSES = ['open', 'under_review', 'resolved', 'dismissed'];
const CLOSED_STATUSES = ['resolved', 'dismissed'];
const TRANSITIONS = {
  open: ['under_review', 'resolved', 'dismissed'],
  under_review: ['resolved', 'dismissed'],
  resolved: ['under_review'],
  dismissed: ['under_review'],
};

// ---------------------------------------------------------------- targets

// Resolves and authorises the target. Returns { bookingId, equipmentId, reportedUserId }.
async function resolveTarget(db, user, { targetType, targetId }) {
  if (targetType === 'booking') {
    const [[booking]] = await db.query(
      'SELECT b.id, b.renter_id, b.equipment_id, e.owner_id FROM bookings b JOIN equipment e ON e.id = b.equipment_id WHERE b.id = ?',
      [targetId],
    );
    if (!booking || (booking.renter_id !== user.id && booking.owner_id !== user.id)) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'This booking does not exist.');
    }
    const other = booking.renter_id === user.id ? booking.owner_id : booking.renter_id;
    return { bookingId: booking.id, equipmentId: booking.equipment_id, reportedUserId: other === user.id ? null : other };
  }

  if (targetType === 'equipment') {
    const [[listing]] = await db.query(
      `SELECT e.id, e.owner_id, e.status, u.account_status,
              EXISTS (SELECT 1 FROM bookings b WHERE b.equipment_id = e.id AND b.renter_id = ?) AS has_booked
         FROM equipment e JOIN users u ON u.id = e.owner_id WHERE e.id = ?`,
      [user.id, targetId],
    );
    const visible = listing && ((listing.status === 'active' && listing.account_status === 'active') || listing.has_booked);
    if (!visible) throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist or is no longer available.');
    if (listing.owner_id === user.id) throw new AppError(403, 'OWN_LISTING', 'You cannot report your own listing.');
    return { bookingId: null, equipmentId: listing.id, reportedUserId: listing.owner_id };
  }

  if (targetId === user.id) {
    throw new AppError(400, 'CANNOT_REPORT_SELF', 'You cannot report yourself.', [{ field: 'targetId', message: 'You cannot report yourself.' }]);
  }
  const [[target]] = await db.query(
    `SELECT u.id,
            EXISTS (SELECT 1 FROM bookings b JOIN equipment e ON e.id = b.equipment_id
                     WHERE (b.renter_id = ? AND e.owner_id = u.id) OR (b.renter_id = u.id AND e.owner_id = ?)) AS related
       FROM users u WHERE u.id = ? AND u.role <> 'admin'`,
    [user.id, user.id, targetId],
  );
  if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'This user does not exist.');
  if (!target.related) {
    throw new AppError(403, 'REPORT_NO_RELATIONSHIP', 'You can report people you have a booking with. To report a listing, use “Report this listing” on its page.');
  }
  return { bookingId: null, equipmentId: null, reportedUserId: target.id };
}

const TARGET_COLUMN = { booking: 'booking_id', equipment: 'equipment_id', user: 'reported_user_id' };

// ---------------------------------------------------------------- mapping

const REPORT_SELECT_SQL = `
  SELECT r.*, rp.full_name AS reporter_name, ru.email AS reporter_email, ru.role AS reporter_role,
         tp.full_name AS reported_name, tu.account_status AS reported_status, tu.role AS reported_role,
         b.booking_reference, b.status AS booking_status, e.title AS equipment_title, e.status AS equipment_status
    FROM user_reports r
    JOIN users ru ON ru.id = r.reporter_id
    JOIN user_profiles rp ON rp.user_id = r.reporter_id
    LEFT JOIN users tu ON tu.id = r.reported_user_id
    LEFT JOIN user_profiles tp ON tp.user_id = r.reported_user_id
    LEFT JOIN bookings b ON b.id = r.booking_id
    LEFT JOIN equipment e ON e.id = r.equipment_id`;

// What the reporter sees about their own report.
function mapForReporter(row) {
  return {
    id: row.id,
    targetType: row.target_type,
    booking: row.booking_id ? { id: row.booking_id, reference: row.booking_reference } : null,
    equipment: row.equipment_id ? { id: row.equipment_id, title: row.equipment_title } : null,
    reportedUser: row.reported_user_id ? { fullName: row.reported_name } : null,
    category: row.category,
    description: row.description,
    status: row.status,
    // Only the note that closed the report is shared with the reporter.
    resolutionNote: row.resolution_note,
    resolvedAt: row.resolved_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapForAdmin(row) {
  return {
    ...mapForReporter(row),
    reporter: { id: row.reporter_id, fullName: row.reporter_name, email: row.reporter_email, role: row.reporter_role },
    booking: row.booking_id ? { id: row.booking_id, reference: row.booking_reference, status: row.booking_status } : null,
    equipment: row.equipment_id ? { id: row.equipment_id, title: row.equipment_title, status: row.equipment_status } : null,
    reportedUser: row.reported_user_id
      ? { id: row.reported_user_id, fullName: row.reported_name, role: row.reported_role, accountStatus: row.reported_status }
      : null,
    allowedStatuses: TRANSITIONS[row.status],
  };
}

// ---------------------------------------------------------------- renters and owners

// POST /reports. input: { targetType, targetId, category, description }.
export async function createReport(user, input) {
  if (user.role === 'admin') {
    throw new AppError(403, 'REPORT_ADMIN', 'Administrators handle reports rather than file them.');
  }
  const reportId = await withTransaction(async (conn) => {
    const target = await resolveTarget(conn, user, input);
    const column = TARGET_COLUMN[input.targetType];
    const targetValue = { booking_id: target.bookingId, equipment_id: target.equipmentId, reported_user_id: target.reportedUserId }[column];

    // Serialise this reporter's submissions so two identical clicks cannot both get through.
    await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [user.id]);
    const [[open]] = await conn.query(
      `SELECT id FROM user_reports WHERE reporter_id = ? AND target_type = ? AND ${column} = ? AND status IN ('open', 'under_review')`,
      [user.id, input.targetType, targetValue],
    );
    if (open) {
      throw new AppError(409, 'REPORT_ALREADY_OPEN', 'You already have an open report about this. An administrator will review it; you can follow it under My reports.',
        undefined, { reportId: open.id });
    }
    const [result] = await conn.query(
      `INSERT INTO user_reports (reporter_id, target_type, booking_id, equipment_id, reported_user_id, category, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
      [user.id, input.targetType, target.bookingId, target.equipmentId, target.reportedUserId, input.category, input.description],
    );
    return result.insertId;
  });
  const [[row]] = await pool.query(`${REPORT_SELECT_SQL} WHERE r.id = ?`, [reportId]);
  return mapForReporter(row);
}

// GET /reports/mine
export async function listMyReports(user) {
  const [rows] = await pool.query(`${REPORT_SELECT_SQL} WHERE r.reporter_id = ? ORDER BY r.created_at DESC, r.id DESC`, [user.id]);
  return { items: rows.map(mapForReporter) };
}

// ---------------------------------------------------------------- administrators

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

// GET /admin/reports?status=&targetType=&category=&q=&page=
export async function listReports({ status, targetType, category, q, page = 1, pageSize = 20 }) {
  const where = [];
  const params = [];
  if (status === 'active') where.push("r.status IN ('open', 'under_review')");
  else if (status) { where.push('r.status = ?'); params.push(status); }
  if (targetType) { where.push('r.target_type = ?'); params.push(targetType); }
  if (category) { where.push('r.category = ?'); params.push(category); }
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(r.description LIKE ? OR rp.full_name LIKE ? OR ru.email LIKE ? OR tp.full_name LIKE ? OR b.booking_reference LIKE ? OR e.title LIKE ?)');
    params.push(like, like, like, like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const fromSql = REPORT_SELECT_SQL.slice(REPORT_SELECT_SQL.indexOf('FROM'));
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${fromSql} ${whereSql}`, params);
  const [rows] = await pool.query(
    `${REPORT_SELECT_SQL} ${whereSql} ORDER BY FIELD(r.status, 'open', 'under_review', 'resolved', 'dismissed'), r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows.map(mapForAdmin), page, pageSize, total: Number(total), totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)) };
}

async function reportDetails(db, reportId) {
  const [[row]] = await db.query(`${REPORT_SELECT_SQL} WHERE r.id = ?`, [reportId]);
  if (!row) throw new AppError(404, 'REPORT_NOT_FOUND', 'This report does not exist.');
  const [events] = await db.query(
    `SELECT ev.*, p.full_name AS admin_name FROM report_events ev JOIN user_profiles p ON p.user_id = ev.admin_id
      WHERE ev.report_id = ? ORDER BY ev.created_at, ev.id`,
    [reportId],
  );
  // Other reports about the same related user or listing, for context.
  const [[related]] = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM user_reports WHERE reported_user_id = ? AND id <> ?) AS about_user,
       (SELECT COUNT(*) FROM user_reports WHERE equipment_id = ? AND id <> ?) AS about_listing`,
    [row.reported_user_id, row.id, row.equipment_id, row.id],
  );
  return {
    ...mapForAdmin(row),
    events: events.map((event) => ({
      fromStatus: event.from_status, toStatus: event.to_status, note: event.note,
      admin: { id: event.admin_id, fullName: event.admin_name }, at: event.created_at,
    })),
    otherReports: { aboutRelatedUser: Number(related.about_user), aboutListing: Number(related.about_listing) },
  };
}

// GET /admin/reports/:id
export function getReportForAdmin(reportId) {
  return reportDetails(pool, reportId);
}

// POST /admin/reports/:id/status. input: { status, note }. status may equal the current
// status (a note only) while the report is open or under review.
export async function updateReport(admin, reportId, { status, note }) {
  await withTransaction(async (conn) => {
    const [[report]] = await conn.query('SELECT id, status FROM user_reports WHERE id = ? FOR UPDATE', [reportId]);
    if (!report) throw new AppError(404, 'REPORT_NOT_FOUND', 'This report does not exist.');
    const noteOnly = status === report.status;
    if (noteOnly && CLOSED_STATUSES.includes(report.status)) {
      throw new AppError(409, 'REPORT_CLOSED', `This report is ${report.status}. Reopen it to add notes.`);
    }
    if (!noteOnly && !TRANSITIONS[report.status].includes(status)) {
      throw new AppError(409, 'INVALID_REPORT_TRANSITION', `A report that is ${report.status.replace('_', ' ')} cannot be moved to ${status.replace('_', ' ')}.`);
    }

    if (CLOSED_STATUSES.includes(status) && !noteOnly) {
      await conn.query(
        'UPDATE user_reports SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = UTC_TIMESTAMP(3) WHERE id = ?',
        [status, note, admin.id, report.id],
      );
    } else if (!noteOnly) {
      // Reopening clears the previous outcome; it stays in report_events.
      await conn.query('UPDATE user_reports SET status = ?, resolution_note = NULL, resolved_by = NULL, resolved_at = NULL WHERE id = ?', [status, report.id]);
    }
    await conn.query(
      'INSERT INTO report_events (report_id, admin_id, from_status, to_status, note, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))',
      [report.id, admin.id, report.status, status, note],
    );
    await conn.query(
      `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, reason, details) VALUES (?, ?, 'user_report', ?, ?, ?)`,
      [admin.id, noteOnly ? 'report.note' : 'report.status_change', report.id, note, JSON.stringify({ from: report.status, to: status })],
    );
  });
  return reportDetails(pool, reportId);
}
