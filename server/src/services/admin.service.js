// Administrative dashboard, account management and read-only inspection lists.
//
// Every number and row here is read from the database at request time; nothing is cached
// or estimated. Lists are paginated, searchable and filterable on the server.
//
// ACCOUNT SUSPENSION (users.account_status)
//   - A reason is required; the change is audit-logged with the open booking count.
//   - Suspending signs the account out everywhere (its sessions are deleted). Login and every
//     authenticated request are refused while suspended; an owner's listings disappear from
//     the marketplace and cannot be booked. Nothing is deleted or cancelled automatically:
//     bookings, payments, condition reports and reviews are kept, and an administrator
//     decides separately whether any open booking should be cancelled.
//   - Administrators cannot suspend themselves, and the last active administrator can never
//     be suspended. Admin rows are locked while this is checked, so two administrators
//     suspending each other at the same moment cannot both succeed.
import { pool } from '../db/pool.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';
import { LISTING_RATING_SQL, ratingFrom } from '../utils/ratings.js';

const CURRENT_BOOKING_STATUSES = ['pending', 'approved', 'active'];

// Pending requests past their decision deadline count as expired (the booking module applies
// this lazily when the booking is next touched).
const EFFECTIVE_STATUS_SQL = "CASE WHEN b.status = 'pending' AND b.expires_at <= UTC_TIMESTAMP(3) THEN 'expired' ELSE b.status END";

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function paged(items, total, page, pageSize) {
  return { items, page, pageSize, total: Number(total), totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)) };
}

const counts = (rows, key) => Object.fromEntries(rows.map((row) => [row[key], Number(row.n)]));

// ---------------------------------------------------------------- dashboard

// All figures come from the tables at the moment of the call. `db` lets a test read the
// figures and its own expectations from one consistent snapshot.
export async function dashboardStats(db = pool) {
  const [users] = await db.query('SELECT role, account_status, COUNT(*) AS n FROM users GROUP BY role, account_status');
  const [listings] = await db.query('SELECT status, COUNT(*) AS n FROM equipment GROUP BY status');
  const [bookings] = await db.query(`SELECT ${EFFECTIVE_STATUS_SQL} AS status, COUNT(*) AS n FROM bookings b GROUP BY 1`);
  const [[rentals]] = await db.query(
    "SELECT COUNT(*) AS active, COALESCE(SUM(end_at < UTC_TIMESTAMP(3)), 0) AS overdue FROM bookings WHERE status = 'active'",
  );
  const [reports] = await db.query('SELECT status, COUNT(*) AS n FROM user_reports GROUP BY status');
  const [[payments]] = await db.query(
    `SELECT COALESCE(SUM(renter_acknowledgement = 'disputed'), 0) AS disputed,
            COALESCE(SUM(component = 'security_deposit' AND status = 'held'), 0) AS deposits_held
       FROM payment_records`,
  );
  const [[reviews]] = await db.query("SELECT COUNT(*) AS total, COALESCE(SUM(status = 'hidden'), 0) AS hidden FROM reviews");

  const byRole = {};
  let totalUsers = 0;
  let suspendedUsers = 0;
  for (const row of users) {
    byRole[row.role] ??= { active: 0, suspended: 0 };
    byRole[row.role][row.account_status] = Number(row.n);
    totalUsers += Number(row.n);
    if (row.account_status === 'suspended') suspendedUsers += Number(row.n);
  }
  const reportCounts = counts(reports, 'status');
  return {
    generatedAt: new Date(),
    users: { total: totalUsers, suspended: suspendedUsers, byRole },
    listings: { byStatus: counts(listings, 'status') },
    bookings: { byStatus: counts(bookings, 'status') },
    rentals: { active: Number(rentals.active), overdue: Number(rentals.overdue) },
    reports: { byStatus: reportCounts, needingAttention: (reportCounts.open ?? 0) + (reportCounts.under_review ?? 0) },
    payments: { disputed: Number(payments.disputed), depositsHeld: Number(payments.deposits_held) },
    reviews: { total: Number(reviews.total), hidden: Number(reviews.hidden) },
    pendingIssues: await pendingIssues(db),
  };
}

// Everything that is waiting for an administrator (or is going wrong) right now, oldest
// first. Each item links to where it is handled. Only real rows: nothing when all is quiet.
export async function pendingIssues(db = pool, limit = 25) {
  const [reports] = await db.query(
    `SELECT r.id, r.category, r.target_type, r.status, r.created_at, b.booking_reference, e.title
       FROM user_reports r LEFT JOIN bookings b ON b.id = r.booking_id LEFT JOIN equipment e ON e.id = r.equipment_id
      WHERE r.status IN ('open', 'under_review') ORDER BY r.created_at LIMIT ?`, [limit]);
  const [claims] = await db.query(
    `SELECT c.id, c.booking_id, c.reason, c.proposed_deduction, c.created_at, b.booking_reference
       FROM deposit_claims c JOIN bookings b ON b.id = c.booking_id WHERE c.status = 'open' ORDER BY c.created_at LIMIT ?`, [limit]);
  const [disputes] = await db.query(
    `SELECT r.id, r.booking_id, r.component, r.updated_at, b.booking_reference
       FROM payment_records r JOIN bookings b ON b.id = r.booking_id WHERE r.renter_acknowledgement = 'disputed' ORDER BY r.updated_at LIMIT ?`, [limit]);
  const [failedRefunds] = await db.query(
    `SELECT r.id, r.booking_id, r.updated_at, b.booking_reference
       FROM payment_records r JOIN bookings b ON b.id = r.booking_id WHERE r.status = 'refund_failed' ORDER BY r.updated_at LIMIT ?`, [limit]);
  const [overdue] = await db.query(
    `SELECT b.id, b.booking_reference, b.end_at, e.title FROM bookings b JOIN equipment e ON e.id = b.equipment_id
      WHERE b.status = 'active' AND b.end_at < UTC_TIMESTAMP(3) ORDER BY b.end_at LIMIT ?`, [limit]);

  const items = [
    ...reports.map((r) => ({
      type: 'report', id: r.id, since: r.created_at, link: `/admin/reports/${r.id}`,
      title: `Report #${r.id}: ${r.category.replace('_', ' ')}`,
      detail: `${r.status === 'open' ? 'Not reviewed yet' : 'Under review'} · about ${r.target_type === 'booking' ? `booking ${r.booking_reference}` : r.target_type === 'equipment' ? `listing “${r.title}”` : 'a person'}`,
    })),
    ...claims.map((c) => ({
      type: 'deposit_claim', id: c.id, since: c.created_at, link: `/bookings/${c.booking_id}`,
      title: `Deposit claim (${c.reason.replace('_', ' ')}) on ${c.booking_reference}`,
      detail: c.proposed_deduction ? `Owner proposes keeping Rs. ${c.proposed_deduction}; renter has not agreed` : 'No agreed amount yet',
    })),
    ...disputes.map((d) => ({
      type: 'payment_dispute', id: d.id, since: d.updated_at, link: `/bookings/${d.booking_id}`,
      title: `Disputed ${d.component === 'rental_fee' ? 'rental fee record' : 'deposit record'} on ${d.booking_reference}`,
      detail: 'The renter disputes what the owner recorded',
    })),
    ...failedRefunds.map((f) => ({
      type: 'refund_failed', id: f.id, since: f.updated_at, link: `/bookings/${f.booking_id}`,
      title: `Deposit refund failed on ${f.booking_reference}`, detail: 'Waiting for the owner to retry the refund',
    })),
    ...overdue.map((o) => ({
      type: 'overdue_rental', id: o.id, since: o.end_at, link: `/bookings/${o.id}`,
      title: `Overdue: ${o.title} (${o.booking_reference})`, detail: 'Return not verified after the agreed end',
    })),
  ].sort((a, b) => a.since - b.since);
  return { total: items.length, items: items.slice(0, limit) };
}

// ---------------------------------------------------------------- users

// GET /admin/users?q=&role=&status=&page=
export async function listUsers({ q, role, status, page = 1, pageSize = 20 }) {
  const where = [];
  const params = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(p.full_name LIKE ? OR u.email LIKE ? OR p.city LIKE ?)');
    params.push(like, like, like);
  }
  if (role) { where.push('u.role = ?'); params.push(role); }
  if (status) { where.push('u.account_status = ?'); params.push(status); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const fromSql = `FROM users u JOIN user_profiles p ON p.user_id = u.id ${whereSql}`;

  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${fromSql}`, params);
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.role, u.account_status, u.is_demo_data, u.created_at, u.last_login_at, p.full_name, p.city,
            (SELECT COUNT(*) FROM equipment e WHERE e.owner_id = u.id) AS listing_count,
            (SELECT COUNT(*) FROM bookings b WHERE b.renter_id = u.id) AS rental_count,
            (SELECT COUNT(*) FROM user_reports r WHERE r.reported_user_id = u.id AND r.status IN ('open', 'under_review')) AS open_reports
       ${fromSql}
      ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return paged(rows.map((row) => ({
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    city: row.city,
    role: row.role,
    accountStatus: row.account_status,
    isDemoData: Boolean(row.is_demo_data),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    listingCount: Number(row.listing_count),
    rentalCount: Number(row.rental_count),
    openReportsAgainst: Number(row.open_reports),
  })), total, page, pageSize);
}

const BOOKING_LIST_SQL = `
  SELECT b.id, b.booking_reference, ${EFFECTIVE_STATUS_SQL} AS status, b.start_at, b.end_at, b.rental_amount, b.deposit_amount, b.created_at,
         e.id AS equipment_id, e.title, b.renter_id, rp.full_name AS renter_name, e.owner_id, op.full_name AS owner_name
    FROM bookings b
    JOIN equipment e ON e.id = b.equipment_id
    JOIN user_profiles rp ON rp.user_id = b.renter_id
    JOIN user_profiles op ON op.user_id = e.owner_id`;

function mapBookingRow(row) {
  return {
    id: row.id,
    reference: row.booking_reference,
    status: row.status,
    // Current = still pending, confirmed or out; everything else is history.
    isCurrent: CURRENT_BOOKING_STATUSES.includes(row.status),
    startAt: row.start_at,
    endAt: row.end_at,
    rentalAmount: row.rental_amount,
    depositAmount: row.deposit_amount,
    createdAt: row.created_at,
    equipment: { id: row.equipment_id, title: row.title },
    renter: { id: row.renter_id, fullName: row.renter_name },
    owner: { id: row.owner_id, fullName: row.owner_name },
  };
}

async function suspensionBlocker(db, admin, target) {
  if (target.id === admin.id) return { code: 'CANNOT_SUSPEND_SELF', message: 'You cannot suspend your own account.' };
  if (target.role === 'admin' && target.account_status === 'active') {
    const [[{ n }]] = await db.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND account_status = 'active' AND id <> ?", [target.id]);
    if (Number(n) === 0) return { code: 'LAST_ADMIN', message: 'This is the last active administrator account, so it cannot be suspended.' };
  }
  return null;
}

// GET /admin/users/:id. Account details (never the password hash), what they own and
// rent, current versus past bookings, reports and the audit trail about them.
export async function getUserForAdmin(admin, userId) {
  const [[user]] = await pool.query(
    `SELECT u.id, u.email, u.role, u.account_status, u.is_demo_data, u.created_at, u.last_login_at,
            p.full_name, p.phone, p.city, p.bio
       FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ?`,
    [userId],
  );
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'This user does not exist.');

  const [listings] = await pool.query(
    `SELECT e.id, e.title, e.status, e.created_at, ${LISTING_RATING_SQL},
            (SELECT COUNT(*) FROM bookings b WHERE b.equipment_id = e.id AND b.status IN ('pending', 'approved', 'active')) AS open_bookings
       FROM equipment e WHERE e.owner_id = ? ORDER BY e.created_at DESC`,
    [user.id],
  );
  const [bookings] = await pool.query(`${BOOKING_LIST_SQL} WHERE b.renter_id = ? OR e.owner_id = ? ORDER BY b.start_at DESC, b.id DESC`, [user.id, user.id]);
  const [reports] = await pool.query(
    `SELECT id, target_type, category, status, created_at, reporter_id = ? AS filed_by_user FROM user_reports
      WHERE reporter_id = ? OR reported_user_id = ? ORDER BY created_at DESC`,
    [user.id, user.id, user.id],
  );
  const [audit] = await pool.query(
    `SELECT l.id, l.action, l.reason, l.details, l.created_at, p.full_name AS admin_name FROM admin_audit_logs l
       JOIN user_profiles p ON p.user_id = l.admin_id
      WHERE l.target_type = 'user' AND l.target_id = ? ORDER BY l.created_at DESC, l.id DESC LIMIT 50`,
    [user.id],
  );
  const [[sessions]] = await pool.query('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ? AND expires_at > UTC_TIMESTAMP(3)', [user.id]);
  const blocker = user.account_status === 'active' ? await suspensionBlocker(pool, admin, user) : null;

  const mappedBookings = bookings.map((row) => ({ ...mapBookingRow(row), userIs: row.renter_id === user.id ? 'renter' : 'owner' }));
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    accountStatus: user.account_status,
    isDemoData: Boolean(user.is_demo_data),
    createdAt: user.created_at,
    lastLoginAt: user.last_login_at,
    activeSessions: Number(sessions.n),
    profile: { fullName: user.full_name, phone: user.phone, city: user.city, bio: user.bio },
    listings: listings.map((row) => ({
      id: row.id, title: row.title, status: row.status, createdAt: row.created_at,
      openBookings: Number(row.open_bookings), rating: ratingFrom(row.rating_average, row.rating_count),
    })),
    bookings: {
      current: mappedBookings.filter((b) => b.isCurrent),
      history: mappedBookings.filter((b) => !b.isCurrent),
    },
    reports: {
      filed: reports.filter((r) => r.filed_by_user).map(mapReportSummary),
      about: reports.filter((r) => !r.filed_by_user).map(mapReportSummary),
    },
    audit: audit.map(mapAuditRow),
    canSuspend: user.account_status === 'active' && !blocker,
    suspendBlocker: blocker,
    canReactivate: user.account_status === 'suspended',
  };
}

function mapReportSummary(row) {
  return { id: row.id, targetType: row.target_type, category: row.category, status: row.status, createdAt: row.created_at };
}

// POST /admin/users/:id/suspend | /reactivate. input: { reason }.
export async function setAccountStatus(admin, userId, toStatus, { reason }) {
  await withTransaction(async (conn) => {
    // Lock the active administrators (in id order) together with the target, so concurrent
    // suspensions of administrators are serialised and the "last admin" check is reliable.
    await conn.query("SELECT id FROM users WHERE role = 'admin' AND account_status = 'active' ORDER BY id FOR UPDATE");
    const [[actor]] = await conn.query('SELECT account_status FROM users WHERE id = ? FOR UPDATE', [admin.id]);
    if (actor?.account_status !== 'active') {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your administrator account has just been suspended.');
    }
    const [[target]] = await conn.query('SELECT id, role, account_status FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'This user does not exist.');
    if (target.account_status === toStatus) {
      throw new AppError(409, 'ACCOUNT_ALREADY_IN_STATE', toStatus === 'suspended' ? 'This account is already suspended.' : 'This account is already active.');
    }
    if (toStatus === 'suspended') {
      const blocker = await suspensionBlocker(conn, admin, target);
      if (blocker) throw new AppError(409, blocker.code, blocker.message);
    }

    await conn.query('UPDATE users SET account_status = ? WHERE id = ?', [toStatus, target.id]);
    let sessionsEnded = 0;
    if (toStatus === 'suspended') {
      const [result] = await conn.query('DELETE FROM user_sessions WHERE user_id = ?', [target.id]);
      sessionsEnded = result.affectedRows;
    }
    const [[{ open }]] = await conn.query(
      `SELECT COUNT(*) AS open FROM bookings b JOIN equipment e ON e.id = b.equipment_id
        WHERE (b.renter_id = ? OR e.owner_id = ?) AND b.status IN ('pending', 'approved', 'active')`,
      [target.id, target.id],
    );
    await conn.query(
      `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, reason, details) VALUES (?, ?, 'user', ?, ?, ?)`,
      [admin.id, toStatus === 'suspended' ? 'user.suspend' : 'user.reactivate', target.id, reason,
        JSON.stringify({ from: target.account_status, to: toStatus, role: target.role, sessionsEnded, openBookings: Number(open) })],
    );
  });
  return getUserForAdmin(admin, userId);
}

// ---------------------------------------------------------------- listings

// GET /admin/listings?q=&status=&page=
export async function listListings({ q, status, page = 1, pageSize = 20 }) {
  const where = [];
  const params = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(e.title LIKE ? OR p.full_name LIKE ? OR u.email LIKE ? OR e.location_city LIKE ?)');
    params.push(like, like, like, like);
  }
  if (status) { where.push('e.status = ?'); params.push(status); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const fromSql = `FROM equipment e JOIN users u ON u.id = e.owner_id JOIN user_profiles p ON p.user_id = e.owner_id ${whereSql}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${fromSql}`, params);
  const [rows] = await pool.query(
    `SELECT e.id, e.title, e.status, e.location_city, e.rental_rate, e.is_demo_data, e.created_at, e.updated_at,
            e.owner_id, p.full_name AS owner_name, u.email AS owner_email, u.account_status AS owner_status, ${LISTING_RATING_SQL},
            (SELECT COUNT(*) FROM bookings b WHERE b.equipment_id = e.id AND b.status IN ('pending', 'approved', 'active')) AS open_bookings,
            (SELECT COUNT(*) FROM bookings b WHERE b.equipment_id = e.id) AS total_bookings,
            (SELECT COUNT(*) FROM user_reports r WHERE r.equipment_id = e.id AND r.status IN ('open', 'under_review')) AS open_reports
       ${fromSql}
      ORDER BY open_reports DESC, e.updated_at DESC, e.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return paged(rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    city: row.location_city,
    rentalRate: row.rental_rate,
    isDemoData: Boolean(row.is_demo_data),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    owner: { id: row.owner_id, fullName: row.owner_name, email: row.owner_email, accountStatus: row.owner_status },
    rating: ratingFrom(row.rating_average, row.rating_count),
    openBookings: Number(row.open_bookings),
    totalBookings: Number(row.total_bookings),
    openReports: Number(row.open_reports),
  })), total, page, pageSize);
}

// GET /admin/listings/:id. A listing with its owner, photos, bookings (current versus
// history), reports and every moderation decision taken on it.
export async function getListingForAdmin(listingId) {
  const [[row]] = await pool.query(
    `SELECT e.*, c.name AS category_name, p.full_name AS owner_name, u.email AS owner_email, u.account_status AS owner_status,
            u.created_at AS owner_since, ${LISTING_RATING_SQL}
       FROM equipment e JOIN categories c ON c.id = e.category_id
       JOIN users u ON u.id = e.owner_id JOIN user_profiles p ON p.user_id = e.owner_id
      WHERE e.id = ?`,
    [listingId],
  );
  if (!row) throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist.');
  const [images] = await pool.query('SELECT id, file_path FROM equipment_images WHERE equipment_id = ? ORDER BY sort_order, id', [row.id]);
  const [bookings] = await pool.query(`${BOOKING_LIST_SQL} WHERE b.equipment_id = ? ORDER BY b.start_at DESC, b.id DESC LIMIT 50`, [row.id]);
  const [reports] = await pool.query(
    `SELECT id, target_type, category, status, created_at, reporter_id = ? AS filed_by_owner FROM user_reports
      WHERE equipment_id = ? ORDER BY created_at DESC`, [row.owner_id, row.id]);
  const [audit] = await pool.query(
    `SELECT l.*, p.full_name AS admin_name FROM admin_audit_logs l JOIN user_profiles p ON p.user_id = l.admin_id
      WHERE l.target_type = 'equipment' AND l.target_id = ? ORDER BY l.created_at DESC, l.id DESC`, [row.id]);
  const mapped = bookings.map(mapBookingRow);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category_name,
    status: row.status,
    condition: row.condition_grade,
    rentalRate: row.rental_rate,
    depositAmount: row.deposit_amount,
    location: { city: row.location_city, area: row.location_area },
    isDemoData: Boolean(row.is_demo_data),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    images: images.map((image) => ({ id: image.id, url: `/uploads/${image.file_path}` })),
    rating: ratingFrom(row.rating_average, row.rating_count),
    owner: { id: row.owner_id, fullName: row.owner_name, email: row.owner_email, accountStatus: row.owner_status, memberSince: row.owner_since },
    bookings: { current: mapped.filter((b) => b.isCurrent), history: mapped.filter((b) => !b.isCurrent) },
    reports: reports.map(mapReportSummary),
    moderationHistory: audit.map(mapAuditRow),
    allowedDecisions: MODERATION_DECISIONS.filter((decision) => decisionAllowed(decision, row.status)),
  };
}

// Listing moderation. There is no pre-publication queue (owners publish their own listings);
// these are decisions an administrator takes on a listing, for example after a report:
//   approve  reviewed and acceptable: stays as it is (the decision is recorded)
//   reject   removed from the marketplace: status suspended; the owner cannot republish it.
//            Listings are never deleted, so bookings, payments and condition records remain.
//   restore  lifts a suspension: status inactive, so the owner decides when to publish again
const MODERATION_DECISIONS = ['approve', 'reject', 'restore'];

function decisionAllowed(decision, status) {
  if (decision === 'restore') return status === 'suspended';
  return status !== 'suspended';
}

// POST /admin/listings/:id/moderation. input: { decision, reason }.
export async function moderateListing(admin, listingId, { decision, reason }) {
  await withTransaction(async (conn) => {
    const [[listing]] = await conn.query('SELECT id, status FROM equipment WHERE id = ? FOR UPDATE', [listingId]);
    if (!listing) throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist.');
    if (!decisionAllowed(decision, listing.status)) {
      throw new AppError(409, 'MODERATION_NOT_ALLOWED', listing.status === 'suspended'
        ? 'This listing is already removed from the marketplace. Restore it first.'
        : 'Only a removed (suspended) listing can be restored.');
    }
    const to = { approve: listing.status, reject: 'suspended', restore: 'inactive' }[decision];
    if (to !== listing.status) await conn.query('UPDATE equipment SET status = ? WHERE id = ? AND status = ?', [to, listing.id, listing.status]);
    const [[{ open }]] = await conn.query(
      "SELECT COUNT(*) AS open FROM bookings WHERE equipment_id = ? AND status IN ('pending', 'approved', 'active')", [listing.id]);
    await conn.query(
      `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, reason, details) VALUES (?, ?, 'equipment', ?, ?, ?)`,
      [admin.id, `equipment.${decision}`, listing.id, reason, JSON.stringify({ from: listing.status, to, openBookings: Number(open) })],
    );
  });
  return getListingForAdmin(listingId);
}

// ---------------------------------------------------------------- bookings and payments

// GET /admin/bookings?q=&status=&period=current|history&page=
export async function listBookings({ q, status, period, page = 1, pageSize = 20 }) {
  const where = [];
  const params = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(b.booking_reference LIKE ? OR e.title LIKE ? OR rp.full_name LIKE ? OR op.full_name LIKE ?)');
    params.push(like, like, like, like);
  }
  if (status) { where.push(`${EFFECTIVE_STATUS_SQL} = ?`); params.push(status); }
  if (period === 'current') where.push(`${EFFECTIVE_STATUS_SQL} IN ('pending', 'approved', 'active')`);
  if (period === 'history') where.push(`${EFFECTIVE_STATUS_SQL} NOT IN ('pending', 'approved', 'active')`);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const fromSql = BOOKING_LIST_SQL.slice(BOOKING_LIST_SQL.indexOf('FROM'));
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${fromSql} ${whereSql}`, params);
  const [rows] = await pool.query(`${BOOKING_LIST_SQL} ${whereSql} ORDER BY b.start_at DESC, b.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
  return paged(rows.map(mapBookingRow), total, page, pageSize);
}

// Queues of payment records that need attention.
const PAYMENT_ISSUES = {
  disputed: "r.renter_acknowledgement = 'disputed'",
  claim_open: "EXISTS (SELECT 1 FROM deposit_claims c WHERE c.payment_record_id = r.id AND c.status = 'open')",
  refund_failed: "r.status = 'refund_failed'",
  refund_pending: "r.status = 'refund_pending'",
};

// GET /admin/payments?q=&component=&status=&acknowledgement=&issue=&page=  (read-only records)
export async function listPaymentRecords({ q, component, status, acknowledgement, issue, page = 1, pageSize = 20 }) {
  const where = [];
  const params = [];
  if (q) { where.push('(b.booking_reference LIKE ? OR e.title LIKE ?)'); params.push(`%${escapeLike(q)}%`, `%${escapeLike(q)}%`); }
  if (component) { where.push('r.component = ?'); params.push(component); }
  if (status) { where.push('r.status = ?'); params.push(status); }
  if (acknowledgement) { where.push('r.renter_acknowledgement = ?'); params.push(acknowledgement); }
  if (issue) where.push(PAYMENT_ISSUES[issue]);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const fromSql = `FROM payment_records r JOIN bookings b ON b.id = r.booking_id JOIN equipment e ON e.id = b.equipment_id ${whereSql}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${fromSql}`, params);
  const [rows] = await pool.query(
    `SELECT r.id, r.component, r.amount, r.status, r.recording_mode, r.renter_acknowledgement, r.retained_amount, r.updated_at,
            b.id AS booking_id, b.booking_reference, b.status AS booking_status, e.title,
            (SELECT f.status FROM deposit_refunds f WHERE f.payment_record_id = r.id ORDER BY f.id DESC LIMIT 1) AS refund_status,
            (SELECT f.mode FROM deposit_refunds f WHERE f.payment_record_id = r.id ORDER BY f.id DESC LIMIT 1) AS refund_mode,
            (SELECT COUNT(*) FROM deposit_refunds f WHERE f.payment_record_id = r.id) AS refund_attempts,
            (SELECT c.reason FROM deposit_claims c WHERE c.payment_record_id = r.id AND c.status = 'open' LIMIT 1) AS open_claim_reason,
            (SELECT c.proposed_deduction FROM deposit_claims c WHERE c.payment_record_id = r.id AND c.status = 'open' LIMIT 1) AS open_claim_proposal
       ${fromSql} ORDER BY r.updated_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return paged(rows.map((row) => ({
    id: row.id,
    component: row.component,
    amount: row.amount,
    status: row.status,
    recordingMode: row.recording_mode,
    retainedAmount: row.retained_amount,
    renterAcknowledgement: row.renter_acknowledgement,
    // Latest refund attempt (deposits): its status and whether it was simulated test data.
    refund: row.refund_status ? { status: row.refund_status, mode: row.refund_mode, attempts: Number(row.refund_attempts) } : null,
    openClaim: row.open_claim_reason ? { reason: row.open_claim_reason, proposedDeduction: row.open_claim_proposal } : null,
    updatedAt: row.updated_at,
    booking: { id: row.booking_id, reference: row.booking_reference, status: row.booking_status, equipmentTitle: row.title },
  })), total, page, pageSize);
}

// ---------------------------------------------------------------- audit log

function mapAuditRow(row) {
  return {
    id: row.id,
    admin: row.admin_id ? { id: row.admin_id, fullName: row.admin_name } : { fullName: row.admin_name },
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    reason: row.reason,
    // Before/after values recorded by each action; never passwords, tokens or card data.
    details: typeof row.details === 'string' ? JSON.parse(row.details) : row.details,
    at: row.created_at,
  };
}

// GET /admin/audit-logs?targetType=&targetId=&action=&adminId=&page=
export async function listAuditLogs({ targetType, targetId, action, adminId, page = 1, pageSize = 30 }) {
  const where = [];
  const params = [];
  if (targetType) { where.push('l.target_type = ?'); params.push(targetType); }
  if (targetId) { where.push('l.target_id = ?'); params.push(targetId); }
  if (action) { where.push('l.action LIKE ?'); params.push(`${escapeLike(action)}%`); }
  if (adminId) { where.push('l.admin_id = ?'); params.push(adminId); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM admin_audit_logs l ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT l.*, p.full_name AS admin_name FROM admin_audit_logs l JOIN user_profiles p ON p.user_id = l.admin_id
      ${whereSql} ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return paged(rows.map(mapAuditRow), total, page, pageSize);
}
