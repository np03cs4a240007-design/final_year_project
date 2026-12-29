// Module 6 tests: QR-verified pickup and return. Authorisation, token lifetime and reuse,
// time windows, duplicate and concurrent scans, the audit trail, completion, and one
// end-to-end run from owner approval to a completed booking.
// Accounts use the reserved @handover-test.invalid domain and are removed afterwards.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { deleteDepositAndConditionData, inspect } from './helpers/fixtures.js';
import { createAccount } from '../src/services/auth.service.js';
import { MAX_MANUAL_ATTEMPTS } from '../src/services/handover.service.js';
import { todayInNepal } from '../src/utils/dates.js';

const TEST_DOMAIN = 'handover-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 100, registerLimit: 100, passwordLimit: 100, handoverLimit: 1000, handoverCodeLimit: 1000 } });
const T = `ho${Date.now().toString(36)}`;
let counter = 0;
const unique = () => `${T}${(counter += 1)}`;

function daysFromToday(days) {
  const [y, m, d] = todayInNepal().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const at = (days, time = '09:00') => `${daysFromToday(days)}T${time}:00+05:45`;

async function signUp(role, label = role) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register')
    .send({ fullName: `Test ${label}`, email: `${label}.${unique()}@${TEST_DOMAIN}`, password: PASSWORD, role });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user };
}

let owner;
let otherOwner;
let renter;
let otherRenter;
let admin;
let categoryId;
const listingIds = [];

async function newListing({ ownerId = owner.user.id, deposit = '2000.00' } = {}) {
  const [result] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, status)
     VALUES (?, ?, ?, 'Equipment used by the handover tests.', 'good', 500.00, ?, 1, 30, 'Lalitpur', 'active')`,
    [ownerId, categoryId, `${T} item ${unique()}`, deposit],
  );
  listingIds.push(result.insertId);
  return result.insertId;
}

// An approved booking inserted directly (the API refuses past start times), starting
// `startMinutes` from now (negative = already started) and lasting `days` days.
// Its payment records are created on the owner's first view of the ledger, as in the app.
async function insertBooking({ listingId, startMinutes = -30, days = 2, status = 'approved', renterId = renter.user.id, deposit = '2000.00' } = {}) {
  const equipmentId = listingId ?? await newListing({ deposit });
  const [result] = await pool.query(
    `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                           daily_rate, rental_amount, deposit_amount, status, expires_at)
     VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, UTC_TIMESTAMP() + INTERVAL ? MINUTE + INTERVAL ? DAY, ?, 500.00, ?, ?, ?,
             IF(? = 'pending', UTC_TIMESTAMP() + INTERVAL 1 HOUR, NULL))`,
    [`H${unique()}`.slice(-10), equipmentId, renterId, startMinutes, startMinutes, days, days, (500 * days).toFixed(2), deposit, status, status],
  );
  await owner.agent.get(`/api/bookings/${result.insertId}/payments`);
  return { bookingId: result.insertId, listingId: equipmentId };
}

const post = (actor, path, body = {}) => actor.agent.post(path).set('X-CSRF-Token', actor.csrf).send(body);
const issue = (actor, bookingId) => post(actor, `/api/bookings/${bookingId}/handover/code`);
const preview = (actor, body) => post(actor, '/api/handovers/preview', body);
const confirm = (actor, body) => post(actor, '/api/handovers/confirm', body);
const act = (actor, recordId, body) => post(actor, `/api/payments/${recordId}/actions`, body);

async function codeFor(bookingId, actor = renter) {
  const res = await issue(actor, bookingId);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const code = res.body.handoverCode;
  return { ...code, token: code.qrPayload.split('#t=')[1] };
}

async function bookingRow(bookingId) {
  const [[row]] = await pool.query('SELECT status FROM bookings WHERE id = ?', [bookingId]);
  return row;
}
async function events(bookingId) {
  const [rows] = await pool.query('SELECT * FROM handover_events WHERE booking_id = ? ORDER BY id', [bookingId]);
  return rows;
}

before(async () => {
  const [rows] = await pool.query("SELECT id FROM categories WHERE slug = 'power-tools'");
  categoryId = rows[0].id;
  const adminEmail = `admin.${unique()}@${TEST_DOMAIN}`;
  await createAccount({ fullName: 'Test Admin', email: adminEmail, password: PASSWORD, role: 'admin' });
  [owner, otherOwner, renter, otherRenter] = await Promise.all([
    signUp('owner'), signUp('owner', 'other-owner'), signUp('renter'), signUp('renter', 'other-renter'),
  ]);
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email: adminEmail, password: PASSWORD });
  admin = { agent, csrf: res.body.csrfToken, user: res.body.user };
});

after(async () => {
  const like = `%@${TEST_DOMAIN}`;
  await pool.query('DELETE r FROM handover_rejections r JOIN users u ON u.id = r.attempted_by WHERE u.email LIKE ?', [like]);
  if (listingIds.length > 0) {
    const byListing = (table) => `DELETE x FROM ${table} x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)`;
    await pool.query(byListing('handover_rejections'), [listingIds]);
    await pool.query(byListing('handover_events'), [listingIds]);
    await pool.query(byListing('handover_tokens'), [listingIds]);
    await deleteDepositAndConditionData(pool, listingIds);
    await pool.query(`DELETE ev FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id
                      JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`, [listingIds]);
    await pool.query(byListing('payment_records'), [listingIds]);
    await pool.query(byListing('booking_status_history'), [listingIds]);
    await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [listingIds]);
    await pool.query('DELETE FROM equipment WHERE id IN (?)', [listingIds]);
  }
  await pool.query('DELETE l FROM admin_audit_logs l JOIN users u ON u.id = l.admin_id WHERE u.email LIKE ?', [like]);
  await pool.query('DELETE FROM users WHERE email LIKE ?', [like]);
  await pool.end();
});

describe('end to end', () => {
  test('owner approval -> pickup -> active rental -> return -> completed, with server timestamps', async (t) => {
    // 1. A real request through the API, approved by the owner.
    const listingId = await newListing();
    const created = await post(renter, '/api/bookings', { equipmentId: listingId, startAt: at(1), endAt: at(3) });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const bookingId = created.body.booking.id;
    assert.equal((await post(owner, `/api/bookings/${bookingId}/approve`)).status, 200);

    // 2. Pickup is tomorrow, so no code can be opened yet.
    const early = await issue(renter, bookingId);
    assert.equal(early.status, 409);
    assert.equal(early.body.error.code, 'PICKUP_TOO_EARLY');

    // 3. Simulate the clock reaching the pickup time: move the agreed period (keeping its
    //    length) so it started 10 minutes ago. The API itself never accepts past times.
    const shiftSeconds = Math.round((new Date(created.body.booking.startAt) - Date.now()) / 1000) + 600;
    await pool.query(
      'UPDATE bookings SET start_at = start_at - INTERVAL ? SECOND, end_at = end_at - INTERVAL ? SECOND WHERE id = ?',
      [shiftSeconds, shiftSeconds, bookingId],
    );

    const details = (await renter.agent.get(`/api/bookings/${bookingId}`)).body.booking;
    assert.equal(details.handover.nextStage, 'pickup');
    assert.equal(details.handover.ready, true);
    assert.equal(details.handover.yourPart, 'show_code');
    assert.equal((await owner.agent.get(`/api/bookings/${bookingId}`)).body.booking.handover.yourPart, 'scan');

    // 4. The renter opens the pickup code; the owner checks it, then confirms it.
    const pickupCode = await codeFor(bookingId);
    assert.equal(pickupCode.stage, 'pickup');
    const checked = await preview(owner, { token: pickupCode.qrPayload, expectedBookingId: bookingId });
    assert.equal(checked.status, 200, JSON.stringify(checked.body));
    assert.equal(checked.body.preview.stage, 'pickup');
    assert.equal(checked.body.preview.booking.reference, created.body.booking.reference);
    assert.equal((await bookingRow(bookingId)).status, 'approved', 'a preview records nothing');

    const beforePickup = Date.now();
    const picked = await confirm(owner, { token: pickupCode.qrPayload, expectedBookingId: bookingId });
    const afterPickup = Date.now();
    assert.equal(picked.status, 201, JSON.stringify(picked.body));
    assert.equal(picked.body.booking.status, 'active');
    const pickupAt = new Date(picked.body.handover.verifiedAt).getTime();
    assert.ok(pickupAt >= beforePickup - 1000 && pickupAt <= afterPickup + 1000, 'the server clock stamped the pickup');
    assert.equal(picked.body.booking.handover.pickup.verifiedAt, picked.body.handover.verifiedAt);

    // 5. Active rental: payments recorded; the deposit cannot be returned while the item is out.
    const ledger = (await owner.agent.get(`/api/bookings/${bookingId}/payments`)).body.payments;
    assert.equal((await act(owner, ledger.rentalFee.id, { action: 'mark_paid', amount: ledger.rentalFee.amount, method: 'cash', mode: 'manual' })).status, 200);
    assert.equal((await act(owner, ledger.deposit.id, { action: 'mark_held', amount: ledger.deposit.amount, method: 'cash', mode: 'manual' })).status, 200);
    const tooSoon = await act(owner, ledger.deposit.id, { action: 'release_deposit' });
    assert.equal(tooSoon.status, 409);
    assert.equal(tooSoon.body.error.code, 'RETURN_NOT_VERIFIED');

    // 6. Return, verified with the manual fallback code this time.
    const returnCode = await codeFor(bookingId);
    assert.equal(returnCode.stage, 'return');
    const beforeReturn = Date.now();
    const returned = await confirm(owner, { bookingId, code: returnCode.manualCode });
    const afterReturn = Date.now();
    assert.equal(returned.status, 201, JSON.stringify(returned.body));
    assert.equal(returned.body.handover.method, 'manual_code');
    assert.equal(returned.body.booking.status, 'returned', 'not completed while the deposit is still held');
    assert.equal(returned.body.completed, false);
    assert.deepEqual(returned.body.booking.handover.outstandingForCompletion, ['security_deposit']);
    const returnAt = new Date(returned.body.handover.verifiedAt).getTime();
    assert.ok(returnAt >= beforeReturn - 1000 && returnAt <= afterReturn + 1000);

    // 7. The deposit is refunded only after the owner's inspection; the confirmed refund is the
    //    last condition, so the booking then completes.
    assert.equal((await act(owner, ledger.deposit.id, { action: 'release_deposit' })).body.error.code, 'INSPECTION_REQUIRED');
    assert.equal((await inspect(owner, bookingId)).status, 201);
    assert.equal((await act(owner, ledger.deposit.id, { action: 'release_deposit' })).body.payments.deposit.status, 'refund_pending');
    const settled = await act(owner, ledger.deposit.id, { action: 'complete_refund', outcome: 'succeeded', method: 'cash' });
    assert.equal(settled.status, 200, JSON.stringify(settled.body));
    assert.equal(settled.body.payments.bookingStatus, 'completed');

    const final = (await renter.agent.get(`/api/bookings/${bookingId}`)).body.booking;
    assert.equal(final.status, 'completed');
    const statusHistory = final.history.filter((h) => h.kind === 'status');
    assert.deepEqual(statusHistory.map((h) => h.toStatus), ['pending', 'approved', 'active', 'returned', 'completed']);
    assert.deepEqual(statusHistory.map((h) => h.by), ['renter', 'owner', 'owner', 'owner', 'system']);
    assert.ok(final.history.some((h) => h.kind === 'condition_report' && h.stage === 'return' && h.by === 'owner'), 'the inspection is in the timeline');
    assert.equal(final.handover.nextStage, null);

    // The database holds exactly one pickup and one return, stamped by the server.
    const rows = await events(bookingId);
    assert.deepEqual(rows.map((r) => [r.stage, r.method, r.presented_by, r.verified_by, r.equipment_id]), [
      ['pickup', 'qr_scan', renter.user.id, owner.user.id, listingId],
      ['return', 'manual_code', renter.user.id, owner.user.id, listingId],
    ]);
    const [tokens] = await pool.query('SELECT stage, used_at FROM handover_tokens WHERE booking_id = ? ORDER BY id', [bookingId]);
    assert.deepEqual(tokens.map((tk) => [tk.stage, tk.used_at?.toISOString()]), rows.map((r) => [r.stage, r.verified_at.toISOString()]));

    t.diagnostic(`booking ${created.body.booking.reference} (id ${bookingId})`);
    for (const row of rows) {
      t.diagnostic(`  ${row.stage.padEnd(6)} verified_at=${row.verified_at.toISOString()} scheduled_at=${row.scheduled_at.toISOString()} method=${row.method} verified_by=${row.verified_by}`);
    }
    for (const entry of statusHistory) t.diagnostic(`  history ${String(entry.fromStatus).padEnd(8)} -> ${entry.toStatus.padEnd(9)} by ${entry.by.padEnd(6)} at ${new Date(entry.at).toISOString()}`);
  });
});

describe('recording handovers', () => {
  test('a valid pickup records exactly one event with one server timestamp', async () => {
    const { bookingId } = await insertBooking();
    const { token } = await codeFor(bookingId);
    const res = await confirm(owner, { token });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const rows = await events(bookingId);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].stage, 'pickup');
    assert.equal(rows[0].verified_at.toISOString(), new Date(res.body.handover.verifiedAt).toISOString());
    const [[history]] = await pool.query("SELECT created_at, changed_by FROM booking_status_history WHERE booking_id = ? AND to_status = 'active'", [bookingId]);
    assert.equal(history.created_at.toISOString(), rows[0].verified_at.toISOString(), 'timeline and event share the timestamp');
    assert.equal(history.changed_by, owner.user.id);
  });

  test('a valid return records exactly one event; a booking with nothing left to settle completes at once', async () => {
    const { bookingId } = await insertBooking({ deposit: '0.00' });
    const ledger = (await owner.agent.get(`/api/bookings/${bookingId}/payments`)).body.payments;
    assert.equal(ledger.deposit, null);
    await act(owner, ledger.rentalFee.id, { action: 'mark_paid', amount: ledger.rentalFee.amount, method: 'cash', mode: 'manual' });

    await confirm(owner, { token: (await codeFor(bookingId)).token });
    const res = await confirm(owner, { token: (await codeFor(bookingId)).token });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.handover.stage, 'return');
    assert.equal(res.body.completed, true);
    assert.equal(res.body.booking.status, 'completed');
    assert.deepEqual((await events(bookingId)).map((r) => r.stage), ['pickup', 'return']);
  });

  test('a late return is recorded and flagged as late', async () => {
    const { bookingId } = await insertBooking({ startMinutes: -3 * 1440, days: 2 }); // ended a day ago
    await pool.query("UPDATE bookings SET status = 'active' WHERE id = ?", [bookingId]);
    const res = await confirm(owner, { token: (await codeFor(bookingId)).token });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.handover.late, true);
    assert.ok(res.body.handover.minutesFromSchedule >= 1439);
  });
});

describe('rejections', () => {
  test('a QR code for a different booking is rejected and changes nothing', async () => {
    const a = await insertBooking();
    const b = await insertBooking();
    const codeA = await codeFor(a.bookingId);
    const res = await confirm(owner, { token: codeA.token, expectedBookingId: b.bookingId });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'HANDOVER_WRONG_BOOKING');
    assert.equal(res.body.error.codeBookingId, a.bookingId);
    // The manual code of booking A typed in for booking B does not match either.
    const manual = await confirm(owner, { bookingId: b.bookingId, code: codeA.manualCode });
    assert.equal(manual.status, 400);
    assert.equal(manual.body.error.code, 'HANDOVER_CODE_INVALID');
    assert.deepEqual([(await bookingRow(a.bookingId)).status, (await bookingRow(b.bookingId)).status], ['approved', 'approved']);
    assert.equal((await events(a.bookingId)).length + (await events(b.bookingId)).length, 0);
  });

  test('unauthenticated requests are rejected', async () => {
    const { bookingId } = await insertBooking();
    const { token } = await codeFor(bookingId);
    assert.equal((await request(app).post('/api/handovers/confirm').send({ token })).status, 401);
    assert.equal((await request(app).post('/api/handovers/preview').send({ token })).status, 401);
    assert.equal((await request(app).post(`/api/bookings/${bookingId}/handover/code`).send({})).status, 401);
    assert.equal((await bookingRow(bookingId)).status, 'approved');
    assert.equal((await events(bookingId)).length, 0);
  });

  test('holding the QR code is not enough: only the listing owner can confirm it', async () => {
    const { bookingId } = await insertBooking();
    const { token } = await codeFor(bookingId);
    for (const [actor, status, code] of [
      [otherOwner, 403, 'HANDOVER_NOT_PARTICIPANT'],
      [otherRenter, 403, 'HANDOVER_NOT_PARTICIPANT'],
      [renter, 403, 'HANDOVER_OWNER_MUST_SCAN'],
      [admin, 403, 'HANDOVER_OWNER_MUST_SCAN'],
    ]) {
      const res = await confirm(actor, { token });
      assert.equal(res.status, status, `${actor.user.role}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error.code, code);
    }
    // Strangers cannot use the manual path to probe someone else's booking.
    assert.equal((await confirm(otherOwner, { bookingId, code: 'AAAA-AAAA' })).status, 404);
    assert.equal((await bookingRow(bookingId)).status, 'approved');

    // Refusals are logged with a reason code only; the token itself is never stored.
    const [logged] = await pool.query('SELECT * FROM handover_rejections WHERE booking_id = ? ORDER BY id', [bookingId]);
    assert.deepEqual(logged.map((r) => r.reason_code), ['HANDOVER_NOT_PARTICIPANT', 'HANDOVER_NOT_PARTICIPANT', 'HANDOVER_OWNER_MUST_SCAN', 'HANDOVER_OWNER_MUST_SCAN', 'BOOKING_NOT_FOUND']);
    assert.ok(!JSON.stringify(logged).includes(token));

    // The refusals did not use up the code: the owner can still confirm it.
    assert.equal((await confirm(owner, { token })).status, 201);
  });

  test('only the renter can open a code', async () => {
    const { bookingId } = await insertBooking();
    assert.equal((await issue(owner, bookingId)).body.error.code, 'HANDOVER_RENTER_SHOWS_CODE');
    assert.equal((await issue(admin, bookingId)).body.error.code, 'HANDOVER_PARTIES_ONLY');
    assert.equal((await issue(otherRenter, bookingId)).status, 404);
  });

  test('duplicate pickup and return are rejected without creating duplicate events', async () => {
    const { bookingId } = await insertBooking();
    const pickup = await codeFor(bookingId);
    const first = await confirm(owner, { token: pickup.token });
    assert.equal(first.status, 201);

    const again = await confirm(owner, { token: pickup.token });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'HANDOVER_ALREADY_RECORDED');
    assert.equal(again.body.error.event.verifiedAt, first.body.handover.verifiedAt, 'the retry is told what was recorded');
    assert.equal((await confirm(owner, { bookingId, code: pickup.manualCode })).body.error.code, 'HANDOVER_ALREADY_RECORDED');

    // A new code is now for the return, never a second pickup.
    const ret = await codeFor(bookingId);
    assert.equal(ret.stage, 'return');
    assert.equal((await confirm(owner, { token: ret.token })).status, 201);
    assert.equal((await confirm(owner, { token: ret.token })).body.error.code, 'HANDOVER_ALREADY_RECORDED');
    assert.equal((await issue(renter, bookingId)).body.error.code, 'HANDOVER_FINISHED');

    assert.deepEqual((await events(bookingId)).map((r) => r.stage), ['pickup', 'return']);
    const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM booking_status_history WHERE booking_id = ? AND to_status IN ('active', 'returned')", [bookingId]);
    assert.equal(Number(n), 2);
  });

  test('a return before pickup is rejected', async () => {
    const { bookingId } = await insertBooking();
    // The server only ever issues a pickup code for an approved booking...
    assert.equal((await codeFor(bookingId)).stage, 'pickup');
    // ...so plant a return token directly, as if one had been forged or left over.
    const token = randomBytes(32).toString('base64url');
    await pool.query(
      `INSERT INTO handover_tokens (booking_id, stage, issued_to, token_hash, manual_code_hash, expires_at)
       VALUES (?, 'return', ?, ?, REPEAT('0', 64), UTC_TIMESTAMP(3) + INTERVAL 10 MINUTE)`,
      [bookingId, renter.user.id, createHash('sha256').update(token).digest('hex')],
    );
    const res = await confirm(owner, { token });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'RETURN_BEFORE_PICKUP');
    assert.equal((await bookingRow(bookingId)).status, 'approved');
    assert.equal((await events(bookingId)).length, 0);
  });

  test('the browser cannot choose the stage, status or time', async () => {
    const { bookingId } = await insertBooking();
    const { token } = await codeFor(bookingId);
    for (const extra of [{ stage: 'return' }, { verifiedAt: '2020-01-01T00:00:00Z' }, { status: 'completed' }, { userId: renter.user.id }]) {
      const res = await confirm(owner, { token, ...extra });
      assert.equal(res.status, 400, JSON.stringify(extra));
    }
    assert.equal((await confirm(owner, { token, bookingId, code: 'AAAA-AAAA' })).status, 400, 'token and manual code together');
    assert.equal((await events(bookingId)).length, 0);
  });
});

describe('tokens', () => {
  test('the QR code carries only a random token; the database stores only hashes', async () => {
    const { bookingId } = await insertBooking();
    const code = await codeFor(bookingId);
    // Origin + fixed path + 43-character token in the fragment: no ids, names or amounts.
    assert.match(code.qrPayload, /^https?:\/\/[^/]+\/scan#t=[A-Za-z0-9_-]{43}$/);
    assert.match(code.manualCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const [[row]] = await pool.query('SELECT token_hash, manual_code_hash, TIMESTAMPDIFF(SECOND, created_at, expires_at) AS ttl FROM handover_tokens WHERE booking_id = ?', [bookingId]);
    assert.equal(row.token_hash, createHash('sha256').update(code.token).digest('hex'));
    assert.notEqual(row.manual_code_hash, createHash('sha256').update(code.manualCode.replace('-', '')).digest('hex'), 'manual code hash is keyed');
    assert.equal(Number(row.ttl), 600);
    const res = await issue(renter, bookingId);
    assert.equal(res.headers['cache-control'], 'no-store');
  });

  test('expired, unknown, malformed and replaced tokens are rejected', async () => {
    const { bookingId } = await insertBooking();
    const old = await codeFor(bookingId);
    const current = await codeFor(bookingId);
    const replaced = await confirm(owner, { token: old.token });
    assert.equal(replaced.status, 410);
    assert.equal(replaced.body.error.code, 'HANDOVER_CODE_REPLACED');

    await pool.query(
      `UPDATE handover_tokens SET created_at = created_at - INTERVAL 20 MINUTE, expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 SECOND
        WHERE token_hash = ?`, [createHash('sha256').update(current.token).digest('hex')],
    );
    const expired = await confirm(owner, { token: current.token });
    assert.equal(expired.status, 410);
    assert.equal(expired.body.error.code, 'HANDOVER_CODE_EXPIRED');
    assert.equal((await confirm(owner, { bookingId, code: current.manualCode })).body.error.code, 'HANDOVER_CODE_EXPIRED');

    for (const token of [randomBytes(32).toString('base64url'), 'not-a-token', 'https://example.com/scan#t=abc']) {
      const res = await confirm(owner, { token });
      assert.equal(res.status, 400, token);
      assert.equal(res.body.error.code, 'HANDOVER_CODE_INVALID');
    }
    assert.equal((await bookingRow(bookingId)).status, 'approved');
    assert.equal((await events(bookingId)).length, 0);
  });

  test(`a manual code is disabled after ${MAX_MANUAL_ATTEMPTS} wrong attempts`, async () => {
    const { bookingId } = await insertBooking();
    const code = await codeFor(bookingId);
    for (let i = 1; i <= MAX_MANUAL_ATTEMPTS; i += 1) {
      const res = await preview(owner, { bookingId, code: 'ZZZZ-ZZZZ' });
      assert.equal(res.body.error.code, 'HANDOVER_CODE_INVALID');
      if (i < MAX_MANUAL_ATTEMPTS) assert.match(res.body.error.message, new RegExp(`${MAX_MANUAL_ATTEMPTS - i} attempts? left`));
      else assert.match(res.body.error.message, /disabled/);
    }
    const locked = await confirm(owner, { bookingId, code: code.manualCode });
    assert.equal(locked.status, 410);
    assert.equal(locked.body.error.code, 'HANDOVER_CODE_LOCKED');
    assert.equal((await confirm(owner, { token: code.token })).body.error.code, 'HANDOVER_CODE_LOCKED');
    // A fresh code works, typed in lower case with a space.
    const fresh = await codeFor(bookingId);
    const ok = await confirm(owner, { bookingId, code: fresh.manualCode.toLowerCase().replace('-', ' ') });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
  });
});

describe('concurrency', () => {
  test('simultaneous confirmations of one pickup create exactly one event', async () => {
    const { bookingId } = await insertBooking();
    const code = await codeFor(bookingId);
    const results = await Promise.all([
      ...Array.from({ length: 5 }, () => confirm(owner, { token: code.token })),
      confirm(owner, { bookingId, code: code.manualCode }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409], JSON.stringify(results.map((r) => r.body.error?.code)));
    for (const res of results.filter((r) => r.status === 409)) assert.equal(res.body.error.code, 'HANDOVER_ALREADY_RECORDED');
    assert.equal((await events(bookingId)).length, 1);
    const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM booking_status_history WHERE booking_id = ? AND to_status = 'active'", [bookingId]);
    assert.equal(Number(n), 1);
  });
});

describe('time windows and the previous rental', () => {
  test('pickup is refused before its window opens and after the rental period ended', async () => {
    const tooEarly = await insertBooking({ startMinutes: 120 });
    const early = await issue(renter, tooEarly.bookingId);
    assert.equal(early.status, 409);
    assert.equal(early.body.error.code, 'PICKUP_TOO_EARLY');
    assert.ok(early.body.error.opensAt);

    const justInside = await insertBooking({ startMinutes: 50 }); // the window opens 60 minutes early
    assert.equal((await issue(renter, justInside.bookingId)).status, 201);

    const missed = await insertBooking({ startMinutes: -3 * 1440, days: 2 });
    assert.equal((await issue(renter, missed.bookingId)).body.error.code, 'PICKUP_WINDOW_CLOSED');

    // A code opened in time is still refused once the period has ended.
    const { bookingId } = await insertBooking();
    const { token } = await codeFor(bookingId);
    await pool.query('UPDATE bookings SET start_at = start_at - INTERVAL 5 DAY, end_at = end_at - INTERVAL 5 DAY WHERE id = ?', [bookingId]);
    assert.equal((await confirm(owner, { token })).body.error.code, 'PICKUP_WINDOW_CLOSED');
    assert.equal((await bookingRow(bookingId)).status, 'approved');
  });

  test('a second rental cannot start while the previous one is still out', async () => {
    const listingId = await newListing();
    // The previous renter picked the item up and is now overdue (period ended an hour ago).
    const previous = await insertBooking({ listingId, startMinutes: -2 * 1440 - 60, days: 2, renterId: otherRenter.user.id });
    await pool.query("UPDATE bookings SET status = 'active' WHERE id = ?", [previous.bookingId]);
    const next = await insertBooking({ listingId, startMinutes: -10 });

    const blocked = await issue(renter, next.bookingId);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'PREVIOUS_RENTAL_ACTIVE');
    assert.equal((await renter.agent.get(`/api/bookings/${next.bookingId}`)).body.booking.handover.blocker.code, 'PREVIOUS_RENTAL_ACTIVE');

    // Once the earlier return is verified, the next pickup can go ahead.
    const back = await confirm(owner, { token: (await codeFor(previous.bookingId, otherRenter)).token });
    assert.equal(back.status, 201, JSON.stringify(back.body));
    assert.equal((await confirm(owner, { token: (await codeFor(next.bookingId)).token })).status, 201);
  });

  test('cancelled and pending bookings cannot be handed over', async () => {
    const { bookingId } = await insertBooking();
    const { token } = await codeFor(bookingId);
    await post(admin, `/api/bookings/${bookingId}/cancel`, { reason: 'Listing withdrawn after a safety recall.' });
    const res = await confirm(owner, { token });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'HANDOVER_NOT_ALLOWED');

    const pending = await insertBooking({ status: 'pending' });
    await pool.query('UPDATE bookings SET expires_at = UTC_TIMESTAMP() + INTERVAL 1 HOUR WHERE id = ?', [pending.bookingId]);
    assert.equal((await issue(renter, pending.bookingId)).body.error.code, 'HANDOVER_NOT_ALLOWED');
  });
});
