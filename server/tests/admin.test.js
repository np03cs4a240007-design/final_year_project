// Module 9 tests: the administrative area. Access control, dashboard figures from the
// database, account suspension and its consistent effects, listing moderation, problem
// reports, the audit log, and preservation of rental and condition history.
// Accounts use the reserved @admin-test.invalid domain and are removed afterwards.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { dashboardStats } from '../src/services/admin.service.js';
import { createAccount } from '../src/services/auth.service.js';
import { retryOnDeadlock } from './helpers/fixtures.js';

const TEST_DOMAIN = 'admin-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 1000, registerLimit: 1000, passwordLimit: 100 } });
const T = `ad${Date.now().toString(36)}`;
let counter = 0;
const unique = () => `${T}${(counter += 1)}`;

async function signIn(email) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: PASSWORD });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user, email };
}
async function signUp(role, label = role) {
  const email = `${label}.${unique()}@${TEST_DOMAIN}`;
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ fullName: `Test ${label}`, email, password: PASSWORD, role });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user, email };
}
async function newAdmin(label = 'admin') {
  const email = `${label}.${unique()}@${TEST_DOMAIN}`;
  await createAccount({ fullName: `Test ${label}`, email, password: PASSWORD, role: 'admin' });
  return signIn(email);
}

let admin;
let owner;
let renter;
let otherRenter;
let categoryId;
const listingIds = [];

async function newListing(ownerId = owner.user.id, status = 'active') {
  const [result] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, status)
     VALUES (?, ?, ?, 'Equipment used by the admin tests.', 'good', 500.00, 2000.00, 1, 30, 'Lalitpur', ?)`,
    [ownerId, categoryId, `${T} item ${unique()}`, status],
  );
  await pool.query("INSERT INTO equipment_images (equipment_id, file_path, mime_type, file_size_bytes, sort_order) VALUES (?, ?, 'image/png', 10, 0)",
    [result.insertId, `equipment/${result.insertId}/test-${unique()}.png`]);
  listingIds.push(result.insertId);
  return result.insertId;
}

async function insertBooking(listingId, { status = 'approved', renterId = renter.user.id, startMinutes = 2 * 1440 } = {}) {
  const [result] = await pool.query(
    `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                           daily_rate, rental_amount, deposit_amount, status, expires_at)
     VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, UTC_TIMESTAMP() + INTERVAL ? MINUTE + INTERVAL 2 DAY, 2, 500.00, 1000.00, 2000.00, ?,
             IF(? = 'pending', UTC_TIMESTAMP() + INTERVAL 1 HOUR, NULL))`,
    [`A${unique()}`.slice(-10), listingId, renterId, startMinutes, startMinutes, status, status],
  );
  return result.insertId;
}

const post = (actor, url, body = {}) => actor.agent.post(url).set('X-CSRF-Token', actor.csrf).send(body);
const report = (actor, body) => post(actor, '/api/reports', body);
const auditFor = async (targetType, targetId) => (await pool.query(
  'SELECT admin_id, action, reason, details, created_at FROM admin_audit_logs WHERE target_type = ? AND target_id = ? ORDER BY id', [targetType, targetId],
))[0];

before(async () => {
  const [rows] = await pool.query("SELECT id FROM categories WHERE slug = 'power-tools'");
  categoryId = rows[0].id;
  admin = await newAdmin();
  [owner, renter, otherRenter] = await Promise.all([signUp('owner'), signUp('renter'), signUp('renter', 'other-renter')]);
});

after(async () => {
  const like = `%@${TEST_DOMAIN}`;
  try {
    await retryOnDeadlock(async () => {
      await pool.query(`DELETE ev FROM report_events ev JOIN user_reports r ON r.id = ev.report_id JOIN users u ON u.id = r.reporter_id WHERE u.email LIKE ?`, [like]);
      await pool.query('DELETE r FROM user_reports r JOIN users u ON u.id = r.reporter_id WHERE u.email LIKE ?', [like]);
      if (listingIds.length > 0) {
        const byBooking = (table) => `DELETE x FROM ${table} x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)`;
        await pool.query(`DELETE a FROM condition_report_amendments a JOIN condition_reports r ON r.id = a.report_id WHERE r.equipment_id IN (?)`, [listingIds]);
        await pool.query('DELETE FROM condition_reports WHERE equipment_id IN (?)', [listingIds]);
        await pool.query('DELETE x FROM deposit_refunds x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
        await pool.query('DELETE x FROM deposit_claims x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
        await pool.query(`DELETE ev FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id
                          JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`, [listingIds]);
        await pool.query(byBooking('payment_records'), [listingIds]);
        await pool.query(byBooking('booking_status_history'), [listingIds]);
        await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [listingIds]);
        await pool.query('DELETE FROM equipment_images WHERE equipment_id IN (?)', [listingIds]);
        await pool.query('DELETE FROM equipment WHERE id IN (?)', [listingIds]);
      }
      await pool.query('DELETE l FROM admin_audit_logs l JOIN users u ON u.id = l.admin_id WHERE u.email LIKE ?', [like]);
      await pool.query('DELETE FROM users WHERE email LIKE ?', [like]);
    });
  } finally {
    // Always close the pool, or a failed cleanup leaves the test process hanging.
    await pool.end();
  }
});

const ADMIN_GETS = ['/api/admin/dashboard', '/api/admin/users', '/api/admin/listings', '/api/admin/bookings',
  '/api/admin/payments', '/api/admin/reports', '/api/admin/reviews', '/api/admin/audit-logs'];

describe('access', () => {
  test('non-administrators are refused by the server on every admin endpoint', async () => {
    for (const url of ADMIN_GETS) {
      assert.equal((await request(app).get(url)).status, 401, url);
      for (const actor of [renter, owner]) {
        const res = await actor.agent.get(url);
        assert.equal(res.status, 403, `${actor.user.role} ${url}`);
        assert.equal(res.body.error.code, 'FORBIDDEN');
      }
      assert.equal((await admin.agent.get(url)).status, 200, `admin ${url}`);
    }
    for (const [url, body] of [[`/api/admin/users/${otherRenter.user.id}/suspend`, { reason: 'Trying from a renter account.' }],
      ['/api/admin/reports/1/status', { status: 'dismissed', note: 'Not allowed.' }]]) {
      assert.equal((await post(owner, url, body)).status, 403, url);
    }
    assert.equal((await pool.query('SELECT account_status FROM users WHERE id = ?', [otherRenter.user.id]))[0][0].account_status, 'active');
  });

  test('admin responses never include password hashes or session tokens', async () => {
    const detail = await admin.agent.get(`/api/admin/users/${renter.user.id}`);
    assert.equal(detail.status, 200);
    const text = JSON.stringify(detail.body);
    assert.ok(!/password|token_hash|\$2[aby]\$/.test(text));
    const list = JSON.stringify((await admin.agent.get('/api/admin/users').query({ q: T })).body);
    assert.ok(!/password|token_hash|\$2[aby]\$/.test(list));
  });
});

describe('dashboard', () => {
  test('every figure equals a count of the actual records (same database snapshot)', async () => {
    const conn = await pool.getConnection();
    try {
      await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
      const stats = await dashboardStats(conn);
      const one = async (sql) => Number((await conn.query(sql))[0][0].n);
      assert.equal(stats.users.total, await one('SELECT COUNT(*) AS n FROM users'));
      assert.equal(stats.users.suspended, await one("SELECT COUNT(*) AS n FROM users WHERE account_status = 'suspended'"));
      assert.equal(stats.listings.byStatus.active ?? 0, await one("SELECT COUNT(*) AS n FROM equipment WHERE status = 'active'"));
      assert.equal(stats.rentals.active, await one("SELECT COUNT(*) AS n FROM bookings WHERE status = 'active'"));
      assert.equal(stats.rentals.overdue, await one("SELECT COUNT(*) AS n FROM bookings WHERE status = 'active' AND end_at < UTC_TIMESTAMP(3)"));
      assert.equal(Object.values(stats.bookings.byStatus).reduce((a, b) => a + b, 0), await one('SELECT COUNT(*) AS n FROM bookings'));
      assert.equal(stats.bookings.byStatus.completed ?? 0, await one("SELECT COUNT(*) AS n FROM bookings WHERE status = 'completed'"));
      assert.equal(Object.values(stats.reports.byStatus).reduce((a, b) => a + b, 0), await one('SELECT COUNT(*) AS n FROM user_reports'));
      assert.equal(stats.reports.needingAttention, await one("SELECT COUNT(*) AS n FROM user_reports WHERE status IN ('open', 'under_review')"));
      assert.equal(stats.payments.disputed, await one("SELECT COUNT(*) AS n FROM payment_records WHERE renter_acknowledgement = 'disputed'"));
      await conn.query('COMMIT');
    } finally {
      conn.release();
    }
    const res = await admin.agent.get('/api/admin/dashboard');
    assert.equal(typeof res.body.dashboard.users.total, 'number');
  });

  test('lists are searchable, filterable and paginated, with empty results when nothing matches', async () => {
    const byName = (await admin.agent.get('/api/admin/users').query({ q: T, role: 'renter' })).body;
    assert.ok(byName.items.length >= 2 && byName.items.every((u) => u.role === 'renter' && u.email.includes(T)));
    const none = (await admin.agent.get('/api/admin/users').query({ q: `${T}-nobody-matches` })).body;
    assert.deepEqual([none.items, none.total, none.totalPages], [[], 0, 1]);
    const pageTwo = (await admin.agent.get('/api/admin/audit-logs').query({ page: 2 })).body;
    assert.equal(pageTwo.page, 2);
    assert.equal((await admin.agent.get('/api/admin/users').query({ role: 'superuser' })).status, 400);
    assert.equal((await admin.agent.get('/api/admin/users').query({ sort: 'password' })).status, 400);
  });
});

describe('account suspension', () => {
  test('suspending an owner signs them out, hides their listings and keeps every record; reactivation restores access', async () => {
    const target = await signUp('owner', 'suspended-owner');
    const listingId = await newListing(target.user.id);
    const bookingId = await insertBooking(listingId, { status: 'active', startMinutes: -60 });
    await pool.query(
      `INSERT INTO condition_reports (booking_id, equipment_id, stage, submitted_by, submitter_role, condition_grade, notes, booking_status, created_at)
       VALUES (?, ?, 'pickup', ?, 'renter', 'good', 'Collected in good condition.', 'approved', UTC_TIMESTAMP(3))`, [bookingId, listingId, renter.user.id]);
    const snapshot = async () => ({
      booking: (await pool.query('SELECT status, start_at, end_at, rental_amount FROM bookings WHERE id = ?', [bookingId]))[0],
      condition: (await pool.query('SELECT id, notes FROM condition_reports WHERE booking_id = ?', [bookingId]))[0],
      listing: (await pool.query('SELECT status, title FROM equipment WHERE id = ?', [listingId]))[0],
    });
    const before = await snapshot();
    assert.equal((await request(app).get(`/api/equipment/${listingId}`)).status, 200);

    assert.equal((await post(admin, `/api/admin/users/${target.user.id}/suspend`)).status, 400, 'reason required');
    const res = await post(admin, `/api/admin/users/${target.user.id}/suspend`, { reason: 'Repeated no-shows reported by renters.' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.accountStatus, 'suspended');
    assert.equal(res.body.user.activeSessions, 0);
    assert.equal((await post(admin, `/api/admin/users/${target.user.id}/suspend`, { reason: 'Again.' })).body.error.code, 'ACCOUNT_ALREADY_IN_STATE');

    // Consistent everywhere: old session gone, login refused, listing not public or bookable.
    assert.equal((await target.agent.get('/api/auth/me')).status, 401);
    const login = await request(app).post('/api/auth/login').send({ email: target.email, password: PASSWORD });
    assert.deepEqual([login.status, login.body.error.code], [403, 'ACCOUNT_SUSPENDED']);
    assert.equal((await request(app).get(`/api/equipment/${listingId}`)).status, 404);
    const search = (await request(app).get('/api/equipment').query({ q: T })).body.items.map((i) => i.id);
    assert.ok(!search.includes(listingId));

    // Records are untouched, and the renter can still see their booking.
    assert.deepEqual(await snapshot(), before);
    assert.equal((await renter.agent.get(`/api/bookings/${bookingId}`)).status, 200);
    const detail = res.body.user;
    assert.deepEqual(detail.bookings.current.map((b) => b.id), [bookingId]);
    assert.equal(detail.listings[0].id, listingId);

    const back = await post(admin, `/api/admin/users/${target.user.id}/reactivate`, { reason: 'Owner explained the no-shows; warning given.' });
    assert.equal(back.body.user.accountStatus, 'active');
    assert.equal((await request(app).post('/api/auth/login').send({ email: target.email, password: PASSWORD })).status, 200);
    assert.equal((await request(app).get(`/api/equipment/${listingId}`)).status, 200);

    const audit = await auditFor('user', target.user.id);
    assert.deepEqual(audit.map((a) => [a.admin_id, a.action]), [[admin.user.id, 'user.suspend'], [admin.user.id, 'user.reactivate']]);
    assert.equal(audit[0].reason, 'Repeated no-shows reported by renters.');
    assert.deepEqual([audit[0].details.from, audit[0].details.to, audit[0].details.openBookings], ['active', 'suspended', 1]);
    assert.ok(audit[0].details.sessionsEnded >= 1);
  });

  test('administrators cannot suspend themselves, and two admins suspending each other cannot both succeed', async () => {
    const self = await post(admin, `/api/admin/users/${admin.user.id}/suspend`, { reason: 'Testing self suspension.' });
    assert.deepEqual([self.status, self.body.error.code], [409, 'CANNOT_SUSPEND_SELF']);
    const view = (await admin.agent.get(`/api/admin/users/${admin.user.id}`)).body.user;
    assert.deepEqual([view.canSuspend, view.suspendBlocker.code], [false, 'CANNOT_SUSPEND_SELF']);

    const a = await newAdmin('admin-a');
    const b = await newAdmin('admin-b');
    const results = await Promise.all([
      post(a, `/api/admin/users/${b.user.id}/suspend`, { reason: 'Simultaneous suspension test.' }),
      post(b, `/api/admin/users/${a.user.id}/suspend`, { reason: 'Simultaneous suspension test.' }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 403], JSON.stringify(results.map((r) => r.body.error?.code)));
    const [statuses] = await pool.query('SELECT account_status FROM users WHERE id IN (?, ?)', [a.user.id, b.user.id]);
    assert.deepEqual(statuses.map((s) => s.account_status).sort(), ['active', 'suspended']);
  });
});

describe('listing moderation', () => {
  test('an admin suspends a reported listing with a reason; bookings and condition history are kept; the owner cannot undo it', async () => {
    const listingId = await newListing();
    const pastBooking = await insertBooking(listingId, { status: 'completed', startMinutes: -10 * 1440 });
    await pool.query(
      `INSERT INTO condition_reports (booking_id, equipment_id, stage, submitted_by, submitter_role, condition_grade, notes, booking_status, created_at)
       VALUES (?, ?, 'return', ?, 'owner', 'damaged', 'Crack on the battery cover.', 'returned', UTC_TIMESTAMP(3))`, [pastBooking, listingId, owner.user.id]);
    const before = (await pool.query('SELECT b.status, c.notes FROM bookings b JOIN condition_reports c ON c.booking_id = b.id WHERE b.id = ?', [pastBooking]))[0];

    const patch = (actor, body) => actor.agent.patch(`/api/equipment/${listingId}/status`).set('X-CSRF-Token', actor.csrf).send(body);
    assert.equal((await patch(admin, { status: 'suspended' })).status, 400, 'reason required');
    assert.equal((await patch(admin, { status: 'suspended', reason: 'Listing shows a different, unsafe model.' })).status, 200);
    assert.equal((await request(app).get(`/api/equipment/${listingId}`)).status, 404);
    assert.equal((await patch(owner, { status: 'active' })).body.error.code, 'LISTING_SUSPENDED');

    const listed = (await admin.agent.get('/api/admin/listings').query({ q: T, status: 'suspended' })).body.items.find((l) => l.id === listingId);
    assert.deepEqual([listed.status, listed.totalBookings, listed.owner.id], ['suspended', 1, owner.user.id]);
    assert.deepEqual((await pool.query('SELECT b.status, c.notes FROM bookings b JOIN condition_reports c ON c.booking_id = b.id WHERE b.id = ?', [pastBooking]))[0], before);
    assert.equal((await owner.agent.get(`/api/bookings/${pastBooking}/condition-reports`)).status, 200);

    const audit = await auditFor('equipment', listingId);
    assert.deepEqual([audit[0].action, audit[0].reason, audit[0].details.to], ['equipment.status_change', 'Listing shows a different, unsafe model.', 'suspended']);
  });

  test('admins can inspect bookings and payment records, separating current from past bookings', async () => {
    const listingId = await newListing();
    const current = await insertBooking(listingId, { status: 'approved' });
    const past = await insertBooking(listingId, { status: 'cancelled', startMinutes: 20 * 1440 });
    const currentList = (await admin.agent.get('/api/admin/bookings').query({ q: T, period: 'current' })).body.items.map((b) => b.id);
    const historyList = (await admin.agent.get('/api/admin/bookings').query({ q: T, period: 'history' })).body.items.map((b) => b.id);
    assert.ok(currentList.includes(current) && !currentList.includes(past));
    assert.ok(historyList.includes(past) && !historyList.includes(current));
    await owner.agent.get(`/api/bookings/${current}/payments`); // creates the records
    const payments = (await admin.agent.get('/api/admin/payments').query({ q: T, component: 'rental_fee' })).body.items;
    assert.ok(payments.some((p) => p.booking.id === current && p.status === 'pending'));
  });
});

describe('reports', () => {
  test('renters and owners file reports about bookings, listings and people they deal with; admins review and act', async () => {
    const listingId = await newListing();
    const bookingId = await insertBooking(listingId, { status: 'completed', startMinutes: -5 * 1440 });

    const filed = await report(renter, { targetType: 'booking', targetId: bookingId, category: 'damage', description: 'The drill stopped working on day one; the owner refused to swap it.' });
    assert.equal(filed.status, 201, JSON.stringify(filed.body));
    assert.deepEqual([filed.body.report.status, filed.body.report.booking.id, filed.body.report.reportedUser.fullName], ['open', bookingId, 'Test owner']);
    const again = await report(renter, { targetType: 'booking', targetId: bookingId, category: 'other', description: 'Same booking again, a second report text.' });
    assert.deepEqual([again.status, again.body.error.code, again.body.error.reportId], [409, 'REPORT_ALREADY_OPEN', filed.body.report.id]);

    // The owner can report the renter (they share a booking) and the renter can report the listing.
    assert.equal((await report(owner, { targetType: 'user', targetId: renter.user.id, category: 'late_return', description: 'Returned the drill a full day late without notice.' })).status, 201);
    assert.equal((await report(renter, { targetType: 'equipment', targetId: listingId, category: 'misleading_listing', description: 'Photos show a newer model than the one handed over.' })).status, 201);

    // Refusals: no relationship, not a party, self, own listing, admins, bad input.
    const cases = [
      [otherRenter, { targetType: 'user', targetId: owner.user.id, category: 'conduct' }, 403, 'REPORT_NO_RELATIONSHIP'],
      [otherRenter, { targetType: 'booking', targetId: bookingId, category: 'damage' }, 404, 'BOOKING_NOT_FOUND'],
      [renter, { targetType: 'user', targetId: renter.user.id, category: 'conduct' }, 400, 'CANNOT_REPORT_SELF'],
      [owner, { targetType: 'equipment', targetId: listingId, category: 'other' }, 403, 'OWN_LISTING'],
      [admin, { targetType: 'booking', targetId: bookingId, category: 'other' }, 403, 'REPORT_ADMIN'],
    ];
    for (const [actor, body, status, code] of cases) {
      const res = await report(actor, { ...body, description: 'A detailed description of the problem for review.' });
      assert.deepEqual([res.status, res.body.error.code], [status, code], code);
    }
    for (const body of [{ category: 'damage', description: 'Too short.' }, { category: 'fraud', description: 'A detailed description of the problem.' },
      { category: 'damage', description: 'A detailed description of the problem.', status: 'resolved' }]) {
      assert.equal((await report(otherRenter, { targetType: 'equipment', targetId: listingId, ...body })).status, 400, JSON.stringify(body));
    }

    // Admin review: queue, detail, status changes with notes, audit trail.
    const id = filed.body.report.id;
    const queue = (await admin.agent.get('/api/admin/reports').query({ status: 'active', q: T })).body;
    assert.ok(queue.items.some((r) => r.id === id && r.reporter.email === renter.email));
    const update = (body) => post(admin, `/api/admin/reports/${id}/status`, body);
    assert.equal((await update({ status: 'resolved' })).status, 400, 'note required');
    assert.equal((await update({ status: 'under_review', note: 'Asked both parties for photos.' })).body.report.status, 'under_review');
    assert.equal((await update({ status: 'under_review', note: 'Owner sent the condition report photos.' })).status, 200, 'note only');
    assert.equal((await update({ status: 'open', note: 'Back to open.' })).body.error.code, 'INVALID_REPORT_TRANSITION');
    const resolved = await update({ status: 'resolved', note: 'Condition reports show the fault at pickup; owner warned, fee refund recorded.' });
    assert.equal(resolved.body.report.status, 'resolved');
    assert.deepEqual(resolved.body.report.events.map((e) => [e.fromStatus, e.toStatus]), [['open', 'under_review'], ['under_review', 'under_review'], ['under_review', 'resolved']]);
    assert.equal((await update({ status: 'resolved', note: 'Another note.' })).body.error.code, 'REPORT_CLOSED');

    // The reporter sees the outcome (not the internal notes).
    const mine = (await renter.agent.get('/api/reports/mine')).body.items.find((r) => r.id === id);
    assert.deepEqual([mine.status, mine.resolutionNote], ['resolved', 'Condition reports show the fault at pickup; owner warned, fee refund recorded.']);
    assert.ok(!JSON.stringify(mine).includes('Asked both parties'));
    assert.ok(!('reporter' in mine));

    // Reopening clears the outcome but keeps it in the event history.
    const reopened = await update({ status: 'under_review', note: 'Renter supplied new evidence.' });
    assert.deepEqual([reopened.body.report.status, reopened.body.report.resolutionNote, reopened.body.report.events.length], ['under_review', null, 4]);

    const audit = await auditFor('user_report', id);
    assert.deepEqual(audit.map((a) => a.action), ['report.status_change', 'report.note', 'report.status_change', 'report.status_change']);
    assert.ok(audit.every((a) => a.admin_id === admin.user.id && a.reason && a.created_at));
  });

  test('suspended accounts cannot file reports, and reports about them stay available to admins', async () => {
    const listingId = await newListing();
    const bookingId = await insertBooking(listingId, { status: 'completed', renterId: otherRenter.user.id, startMinutes: -5 * 1440 });
    const filed = (await report(owner, { targetType: 'booking', targetId: bookingId, category: 'no_show', description: 'Renter never collected but disputes the fee.' })).body.report;
    await post(admin, `/api/admin/users/${otherRenter.user.id}/suspend`, { reason: 'Under investigation after an owner report.' });
    assert.equal((await report(otherRenter, { targetType: 'booking', targetId: bookingId, category: 'other', description: 'Trying to report while suspended.' })).status, 401);
    const detail = (await admin.agent.get(`/api/admin/reports/${filed.id}`)).body.report;
    assert.deepEqual([detail.reportedUser.id, detail.reportedUser.accountStatus], [otherRenter.user.id, 'suspended']);
    const userView = (await admin.agent.get(`/api/admin/users/${otherRenter.user.id}`)).body.user;
    assert.ok(userView.reports.about.some((r) => r.id === filed.id));
    assert.ok(userView.bookings.history.some((b) => b.id === bookingId), 'rental history kept and shown');
    await post(admin, `/api/admin/users/${otherRenter.user.id}/reactivate`, { reason: 'Investigation finished.' });
  });
});

describe('audit log', () => {
  test('administrative changes appear in the audit log with admin, action, record, reason and time', async () => {
    const target = await signUp('renter', 'audited');
    await post(admin, `/api/admin/users/${target.user.id}/suspend`, { reason: 'Audit log check.' });
    const log = (await admin.agent.get('/api/admin/audit-logs').query({ targetType: 'user', targetId: target.user.id })).body;
    assert.equal(log.items.length, 1);
    const [entry] = log.items;
    assert.deepEqual([entry.admin.id, entry.action, entry.targetType, entry.targetId, entry.reason], [admin.user.id, 'user.suspend', 'user', target.user.id, 'Audit log check.']);
    assert.ok(entry.at && entry.details.from === 'active');
    assert.ok(!/password|token|cvv|card/i.test(JSON.stringify(entry.details)));
    const byAction = (await admin.agent.get('/api/admin/audit-logs').query({ action: 'user.' })).body.items;
    assert.ok(byAction.every((item) => item.action.startsWith('user.')));
  });
});

describe('listing moderation decisions', () => {
  test('approve records a decision without changing the listing; reject removes it; restore lifts the removal; all audited', async () => {
    const listingId = await newListing();
    await insertBooking(listingId, { status: 'completed', startMinutes: -10 * 1440 });
    const decide = (actor, body) => post(actor, `/api/admin/listings/${listingId}/moderation`, body);

    assert.equal((await decide(owner, { decision: 'reject', reason: 'Trying as the owner.' })).status, 403);
    assert.equal((await owner.agent.get(`/api/admin/listings/${listingId}`)).status, 403);
    assert.equal((await decide(admin, { decision: 'reject' })).status, 400, 'reason required');
    assert.equal((await decide(admin, { decision: 'delete', reason: 'Not a decision.' })).status, 400);

    const detail = (await admin.agent.get(`/api/admin/listings/${listingId}`)).body.listing;
    assert.deepEqual([detail.status, detail.owner.id, detail.bookings.history.length, detail.allowedDecisions], ['active', owner.user.id, 1, ['approve', 'reject']]);

    const approved = await decide(admin, { decision: 'approve', reason: 'Checked against the report; photos match the item.' });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.listing.status, 'active');
    assert.equal((await request(app).get(`/api/equipment/${listingId}`)).status, 200);

    const rejected = await decide(admin, { decision: 'reject', reason: 'Unsafe modification visible in photo 2.' });
    assert.deepEqual([rejected.body.listing.status, rejected.body.listing.allowedDecisions], ['suspended', ['restore']]);
    assert.equal((await request(app).get(`/api/equipment/${listingId}`)).status, 404);
    assert.equal(rejected.body.listing.bookings.history.length, 1, 'booking history kept');
    assert.equal((await decide(admin, { decision: 'approve', reason: 'Approve while removed.' })).body.error.code, 'MODERATION_NOT_ALLOWED');

    const restored = await decide(admin, { decision: 'restore', reason: 'Owner replaced the part; photos updated.' });
    assert.equal(restored.body.listing.status, 'inactive', 'the owner decides when to publish again');

    const audit = await auditFor('equipment', listingId);
    assert.deepEqual(audit.map((a) => [a.action, a.details.from, a.details.to]),
      [['equipment.approve', 'active', 'active'], ['equipment.reject', 'active', 'suspended'], ['equipment.restore', 'suspended', 'inactive']]);
    assert.ok(audit.every((a) => a.admin_id === admin.user.id && a.reason && a.created_at));
    assert.equal(restored.body.listing.moderationHistory.length, 3);
  });
});

describe('pending issues and payment disputes', () => {
  test('the overview lists real pending issues; an admin records a dispute decision without touching the money record', async () => {
    const listingId = await newListing();
    const bookingId = await insertBooking(listingId, { status: 'completed', startMinutes: -10 * 1440 });
    const ledger = (await owner.agent.get(`/api/bookings/${bookingId}/payments`)).body.payments;
    const act = (actor, body) => post(actor, `/api/payments/${ledger.rentalFee.id}/actions`, body);
    await act(owner, { action: 'mark_paid', amount: '1000.00', method: 'cash', mode: 'manual' });
    await act(owner, { action: 'mark_refunded', amount: '1000.00', method: 'cash', mode: 'manual', note: 'Refunded after an early return.' });
    assert.equal((await act(renter, { action: 'dispute', note: 'I never received this refund.' })).status, 200);

    const overview = (await admin.agent.get('/api/admin/dashboard')).body.dashboard;
    const issue = overview.pendingIssues.items.find((i) => i.type === 'payment_dispute' && i.id === ledger.rentalFee.id);
    assert.ok(issue, 'the dispute is listed');
    assert.equal(issue.link, `/bookings/${bookingId}`);
    const queue = (await admin.agent.get('/api/admin/payments').query({ issue: 'disputed', q: T })).body.items;
    assert.ok(queue.some((r) => r.id === ledger.rentalFee.id && r.renterAcknowledgement === 'disputed'));

    // The decision needs an outcome and a note; it never changes the amount or status.
    const before = (await pool.query('SELECT status, amount, recording_mode, settled_at, closed_at FROM payment_records WHERE id = ?', [ledger.rentalFee.id]))[0][0];
    const [[{ events: eventsBefore }]] = await pool.query('SELECT COUNT(*) AS events FROM payment_events WHERE payment_record_id = ?', [ledger.rentalFee.id]);
    assert.equal((await act(admin, { action: 'resolve_dispute', note: 'Checked.' })).status, 400, 'outcome required');
    assert.equal((await act(owner, { action: 'resolve_dispute', disputeOutcome: 'record_stands', note: 'Owner deciding.' })).status, 403);
    const decided = await act(admin, { action: 'resolve_dispute', disputeOutcome: 'renter_upheld', note: 'Owner could not show a transfer receipt; owner asked to refund again.' });
    assert.equal(decided.status, 200, JSON.stringify(decided.body));
    assert.equal(decided.body.payments.rentalFee.renterAcknowledgement, 'dispute_resolved');
    const after = (await pool.query('SELECT status, amount, recording_mode, settled_at, closed_at FROM payment_records WHERE id = ?', [ledger.rentalFee.id]))[0][0];
    assert.deepEqual(after, before, 'status, amount and dates unchanged');
    const [events] = await pool.query('SELECT action, note FROM payment_events WHERE payment_record_id = ? ORDER BY id', [ledger.rentalFee.id]);
    assert.equal(events.length, Number(eventsBefore) + 1, 'history only grows');
    assert.deepEqual([events.at(-1).action, events.at(-1).note.startsWith('Decision: the renter’s dispute is upheld.')], ['resolve_dispute', true]);
    const [[log]] = await pool.query("SELECT action, admin_id, details FROM admin_audit_logs WHERE target_type = 'payment_record' AND target_id = ? ORDER BY id DESC LIMIT 1", [ledger.rentalFee.id]);
    assert.deepEqual([log.action, log.admin_id], ['payment.resolve_dispute', admin.user.id]);
    const details = typeof log.details === 'string' ? JSON.parse(log.details) : log.details;
    assert.deepEqual([details.from, details.to, details.decision], ['disputed', 'dispute_resolved', 'renter_upheld']);
    assert.equal((await act(admin, { action: 'resolve_dispute', disputeOutcome: 'record_stands', note: 'Again.' })).body.error.code, 'NO_DISPUTE');

    const later = (await admin.agent.get('/api/admin/dashboard')).body.dashboard;
    assert.ok(!later.pendingIssues.items.some((i) => i.type === 'payment_dispute' && i.id === ledger.rentalFee.id), 'no longer pending');
  });
});
