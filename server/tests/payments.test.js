// Module 5 tests: payment and deposit records, permissions, amount checks, state
// transitions, privacy, audit trail and integration with booking approval/cancellation.
// Accounts use the reserved @payment-test.invalid domain and are removed afterwards.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { createAccount } from '../src/services/auth.service.js';
import { todayInNepal } from '../src/utils/dates.js';

const TEST_DOMAIN = 'payment-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 100, registerLimit: 100, passwordLimit: 100 } });
const T = `py${Date.now().toString(36)}`;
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

async function newListing({ rate = '500.00', deposit = '2000.00' } = {}) {
  const [result] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, status)
     VALUES (?, ?, ?, 'Equipment used by the payment tests.', 'good', ?, ?, 1, 30, 'Lalitpur', 'active')`,
    [owner.user.id, categoryId, `${T} item ${unique()}`, rate, deposit],
  );
  listingIds.push(result.insertId);
  return result.insertId;
}

const post = (actor, path, body = {}) => actor.agent.post(path).set('X-CSRF-Token', actor.csrf).send(body);
const ledger = (actor, bookingId) => actor.agent.get(`/api/bookings/${bookingId}/payments`);
const act = (actor, recordId, body) => post(actor, `/api/payments/${recordId}/actions`, body);

// A booking requested by `renter` and approved by `owner` through the API.
async function approvedBooking(options = {}, days = [10, 12]) {
  const listingId = await newListing(options);
  const created = await post(renter, '/api/bookings', { equipmentId: listingId, startAt: at(days[0]), endAt: at(days[1]) });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const approved = await post(owner, `/api/bookings/${created.body.booking.id}/approve`);
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const { body } = await ledger(owner, created.body.booking.id);
  return { bookingId: created.body.booking.id, listingId, payments: body.payments };
}

// An approved booking whose rental period is already over (inserted directly: the API
// does not accept past dates), so deposit outcomes are allowed.
async function finishedBooking() {
  const listingId = await newListing();
  const [result] = await pool.query(
    `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                           daily_rate, rental_amount, deposit_amount, status)
     VALUES (?, ?, ?, UTC_TIMESTAMP() - INTERVAL 3 DAY, UTC_TIMESTAMP() - INTERVAL 1 DAY, 2, 500.00, 1000.00, 2000.00, 'approved')`,
    [`F${unique()}`.slice(-10), listingId, renter.user.id],
  );
  const { body } = await ledger(owner, result.insertId); // records are created on first view
  return { bookingId: result.insertId, payments: body.payments };
}

const paid = { action: 'mark_paid', amount: '1000.00', method: 'cash', mode: 'manual', reference: 'RCPT-0042' };
const held = { action: 'mark_held', amount: '2000.00', method: 'bank_transfer', methodDetail: 'NIC Asia', mode: 'manual' };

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
  if (listingIds.length > 0) {
    await pool.query('DELETE x FROM deposit_refunds x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
    await pool.query('DELETE x FROM deposit_claims x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
    await pool.query(`DELETE ev FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id
                      JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`, [listingIds]);
    await pool.query('DELETE r FROM payment_records r JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
    await pool.query('DELETE h FROM booking_status_history h JOIN bookings b ON b.id = h.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
    await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [listingIds]);
    await pool.query('DELETE FROM equipment WHERE id IN (?)', [listingIds]);
  }
  await pool.query('DELETE l FROM admin_audit_logs l JOIN users u ON u.id = l.admin_id WHERE u.email LIKE ?', [like]);
  await pool.query('DELETE FROM users WHERE email LIKE ?', [like]);
  await pool.end();
});

describe('payment record creation', () => {
  test('approving a booking creates a pending fee and deposit record from the snapshot', async () => {
    const { payments } = await approvedBooking();
    assert.equal(payments.rentalFee.amount, '1000.00');
    assert.equal(payments.rentalFee.status, 'pending');
    assert.equal(payments.deposit.amount, '2000.00');
    assert.equal(payments.deposit.status, 'pending');
    assert.deepEqual(payments.totals, { rentalFee: '1000.00', deposit: '2000.00', totalDue: '3000.00' });
    assert.match(payments.notice, /does not process or transfer money/);
    assert.deepEqual(payments.history.map((h) => [h.component, h.action, h.by]), [
      ['rental_fee', 'created', 'system'], ['security_deposit', 'created', 'system'],
    ]);
    assert.deepEqual(payments.rentalFee.allowedActions, ['mark_paid', 'mark_failed']);
  });

  test('pending requests have no payment records yet; a no-deposit listing has no deposit record', async () => {
    const listingId = await newListing();
    const pending = await post(renter, '/api/bookings', { equipmentId: listingId, startAt: at(20), endAt: at(21) });
    const view = await ledger(renter, pending.body.booking.id);
    assert.equal(view.status, 200);
    assert.equal(view.body.payments.rentalFee, null);
    assert.equal(view.body.payments.deposit, null);

    const { payments } = await approvedBooking({ deposit: '0.00' }, [22, 23]);
    assert.equal(payments.rentalFee.amount, '500.00');
    assert.equal(payments.deposit, null);
  });

  test('the booking details include a payment summary', async () => {
    const { bookingId } = await approvedBooking();
    const res = await renter.agent.get(`/api/bookings/${bookingId}`);
    assert.deepEqual(res.body.booking.paymentSummary, {
      rentalFee: { status: 'pending', renterAcknowledgement: 'not_required' },
      deposit: { status: 'pending', renterAcknowledgement: 'not_required' },
    });
  });
});

describe('recording payments', () => {
  test('the owner records the rental fee as paid, with method, reference and mode', async () => {
    const { payments } = await approvedBooking();
    const res = await act(owner, payments.rentalFee.id, paid);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const fee = res.body.payments.rentalFee;
    assert.equal(fee.status, 'paid');
    assert.equal(fee.method, 'cash');
    assert.equal(fee.reference, 'RCPT-0042');
    assert.equal(fee.recordingMode, 'manual');
    assert.ok(fee.settledAt);
    const event = res.body.payments.history.at(-1);
    assert.deepEqual([event.action, event.fromStatus, event.toStatus, event.amount, event.by], ['mark_paid', 'pending', 'paid', '1000.00', 'owner']);
  });

  test('amounts that differ from the booking snapshot are rejected', async () => {
    const { payments } = await approvedBooking();
    for (const amount of ['999.99', '1000.01', '500', '0']) {
      const res = await act(owner, payments.rentalFee.id, { ...paid, amount });
      assert.equal(res.status, 400, amount);
      assert.equal(res.body.error.code, 'AMOUNT_MISMATCH');
      assert.equal(res.body.error.details[0].field, 'amount');
    }
    const deposit = await act(owner, payments.deposit.id, { ...held, amount: '1500' });
    assert.equal(deposit.body.error.code, 'AMOUNT_MISMATCH');
    // Whole rupees without decimals are the same amount.
    assert.equal((await act(owner, payments.rentalFee.id, { ...paid, amount: 1000 })).status, 200);
  });

  test('amounts and statuses cannot be set directly, and card numbers are refused', async () => {
    const { payments } = await approvedBooking();
    for (const extra of [{ status: 'paid' }, { cardNumber: '4111111111111111' }, { cvv: '123' }]) {
      assert.equal((await act(owner, payments.rentalFee.id, { ...paid, ...extra })).status, 400, JSON.stringify(extra));
    }
    for (const field of ['reference', 'note', 'methodDetail']) {
      const res = await act(owner, payments.rentalFee.id, { ...paid, [field]: '4111 1111 1111 1111' });
      assert.equal(res.status, 400, field);
      assert.match(res.body.error.details[0].message, /card numbers/);
    }
  });

  test('method and mode are required when money changes hands; simulated records are labelled', async () => {
    const { payments } = await approvedBooking();
    assert.equal((await act(owner, payments.rentalFee.id, { action: 'mark_paid', amount: '1000', mode: 'manual' })).body.error.details[0].field, 'method');
    assert.equal((await act(owner, payments.rentalFee.id, { action: 'mark_paid', amount: '1000', method: 'cash' })).body.error.details[0].field, 'mode');
    const res = await act(owner, payments.rentalFee.id, { ...paid, mode: 'simulated' });
    assert.equal(res.body.payments.rentalFee.recordingMode, 'simulated');
    assert.equal(res.body.payments.history.at(-1).recordingMode, 'simulated');
  });

  test('a failed payment needs a note and can then be recorded as paid', async () => {
    const { payments } = await approvedBooking();
    assert.equal((await act(owner, payments.rentalFee.id, { action: 'mark_failed' })).body.error.details[0].field, 'note');
    const failed = await act(owner, payments.rentalFee.id, { action: 'mark_failed', note: 'Transfer was returned by the bank.' });
    assert.equal(failed.body.payments.rentalFee.status, 'failed');
    assert.equal((await act(owner, payments.rentalFee.id, paid)).body.payments.rentalFee.status, 'paid');
  });

  test('two simultaneous recordings of the same payment: exactly one succeeds', async () => {
    const { payments } = await approvedBooking();
    const results = await Promise.all([act(owner, payments.rentalFee.id, paid), act(owner, payments.rentalFee.id, paid)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const [[{ events }]] = await pool.query("SELECT COUNT(*) AS events FROM payment_events WHERE payment_record_id = ? AND action = 'mark_paid'", [payments.rentalFee.id]);
    assert.equal(Number(events), 1);
  });
});

describe('unauthorised updates are rejected', () => {
  test('a renter cannot mark their own fee paid or their own deposit held or returned', async () => {
    const { payments } = await finishedBooking();
    for (const [recordId, body] of [
      [payments.rentalFee.id, paid],
      [payments.deposit.id, held],
      [payments.deposit.id, { action: 'release_deposit' }],
    ]) {
      const res = await act(renter, recordId, body);
      assert.equal(res.status, 403, body.action);
      assert.equal(res.body.error.code, 'PAYMENT_ACTION_FORBIDDEN');
    }
    const [rows] = await pool.query('SELECT status FROM payment_records WHERE id IN (?)', [[payments.rentalFee.id, payments.deposit.id]]);
    assert.deepEqual(rows.map((r) => r.status), ['pending', 'pending']);
  });

  test('other users cannot act on, or even find, the record', async () => {
    const { payments } = await approvedBooking();
    assert.equal((await act(otherOwner, payments.rentalFee.id, paid)).status, 404);
    assert.equal((await act(otherRenter, payments.rentalFee.id, paid)).status, 404);
    assert.equal((await request(app).post(`/api/payments/${payments.rentalFee.id}/actions`).send(paid)).status, 401);
  });

  test('only administrators can cancel records, with a note that is audit-logged', async () => {
    const { payments } = await approvedBooking();
    assert.equal((await act(owner, payments.rentalFee.id, { action: 'cancel', note: 'Waived.' })).status, 403);
    assert.equal((await act(admin, payments.rentalFee.id, { action: 'cancel' })).status, 400);
    const res = await act(admin, payments.rentalFee.id, { action: 'cancel', note: 'Duplicate booking, fee waived by support.' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payments.rentalFee.status, 'cancelled');
    assert.equal(res.body.payments.history.at(-1).by, 'admin');
    const [logs] = await pool.query("SELECT action FROM admin_audit_logs WHERE target_type = 'payment_record' AND target_id = ?", [payments.rentalFee.id]);
    assert.deepEqual(logs.map((l) => l.action), ['payment.cancel']);
  });
});

describe('deposit transitions', () => {
  // The full release, refund and claim workflow is covered in tests/deposit.test.js.
  test('a deposit cannot be released before it is held, nor while the booking has not ended or been cancelled', async () => {
    const { payments } = await approvedBooking();
    const early = await act(owner, payments.deposit.id, { action: 'release_deposit' });
    assert.deepEqual([early.status, early.body.error.code], [409, 'INVALID_PAYMENT_TRANSITION']);

    assert.equal((await act(owner, payments.deposit.id, held)).body.payments.deposit.status, 'held');
    const notEnded = await act(owner, payments.deposit.id, { action: 'release_deposit' });
    assert.deepEqual([notEnded.status, notEnded.body.error.code], [409, 'RENTAL_NOT_ENDED']);
    assert.match(notEnded.body.error.message, /returned and inspected, or if the booking is cancelled/);
  });

  test('an approved booking whose period ended without a pickup must be closed before its deposit is released', async () => {
    const { bookingId, payments } = await finishedBooking();
    await act(owner, payments.deposit.id, held);
    const blocked = await act(owner, payments.deposit.id, { action: 'release_deposit' });
    assert.deepEqual([blocked.status, blocked.body.error.code], [409, 'BOOKING_STILL_OPEN']);
    assert.equal((await post(owner, `/api/bookings/${bookingId}/cancel`, { reason: 'Renter never collected the item.' })).status, 200);
    const released = await act(owner, payments.deposit.id, { action: 'release_deposit' });
    assert.equal(released.status, 200, JSON.stringify(released.body));
    assert.equal(released.body.payments.deposit.status, 'refund_pending');
  });

  test('the old one-step return and retain actions no longer exist', async () => {
    const { payments } = await finishedBooking();
    for (const action of ['mark_returned', 'mark_retained']) {
      assert.equal((await act(owner, payments.deposit.id, { action })).status, 400, action);
    }
  });
});

describe('privacy', () => {
  test('only the renter, the listing owner and administrators can see payment records', async () => {
    const { bookingId } = await approvedBooking();
    assert.equal((await ledger(renter, bookingId)).status, 200);
    assert.equal((await ledger(owner, bookingId)).status, 200);
    assert.equal((await ledger(admin, bookingId)).status, 200);
    assert.equal((await ledger(otherRenter, bookingId)).status, 404);
    assert.equal((await ledger(otherOwner, bookingId)).status, 404);
    assert.equal((await request(app).get(`/api/bookings/${bookingId}/payments`)).status, 401);
  });

  test('history does not reveal who the administrator was', async () => {
    const { bookingId, payments } = await approvedBooking();
    await act(admin, payments.rentalFee.id, { action: 'cancel', note: 'Duplicate booking; fee waived after a support call.' });
    const view = await ledger(renter, bookingId);
    const event = view.body.payments.history.at(-1);
    assert.equal(event.by, 'admin');
    assert.ok(!('actorId' in event));
  });

  test('administrators cannot record that money was paid, received or refunded', async () => {
    const { payments } = await finishedBooking();
    const attempts = [
      [payments.rentalFee.id, { ...paid, note: 'Recorded on behalf of the owner after a support call.' }],
      [payments.rentalFee.id, { action: 'mark_failed', note: 'Bank said it bounced.' }],
      [payments.deposit.id, { ...held, note: 'Owner told me by phone.' }],
    ];
    for (const [recordId, body] of attempts) {
      const res = await act(admin, recordId, body);
      assert.deepEqual([res.status, res.body.error.code], [403, 'PAYMENT_ACTION_FORBIDDEN'], body.action);
      assert.match(res.body.error.message, /cannot record that money was paid, received or refunded/);
    }
    const [rows] = await pool.query('SELECT status FROM payment_records WHERE id IN (?) ORDER BY id', [[payments.rentalFee.id, payments.deposit.id]]);
    assert.deepEqual(rows.map((r) => r.status), ['pending', 'pending']);
    // The ledger never offers those actions to an administrator.
    const view = (await ledger(admin, (await pool.query('SELECT booking_id FROM payment_records WHERE id = ?', [payments.rentalFee.id]))[0][0].booking_id)).body.payments;
    assert.deepEqual(view.rentalFee.allowedActions, ['cancel']);
    assert.deepEqual(view.deposit.allowedActions, ['cancel']);
  });
});

describe('integration with booking cancellation', () => {
  test('cancelling a confirmed booking cancels unpaid records, keeps paid ones for refund, and frees the dates', async () => {
    const { bookingId, listingId, payments } = await approvedBooking({}, [40, 42]);
    await act(owner, payments.rentalFee.id, paid);
    const cancelled = await post(renter, `/api/bookings/${bookingId}/cancel`, { reason: 'Project postponed.' });
    assert.equal(cancelled.status, 200);
    assert.deepEqual(cancelled.body.booking.paymentSummary, {
      rentalFee: { status: 'paid', renterAcknowledgement: 'not_required' },
      deposit: { status: 'cancelled', renterAcknowledgement: 'not_required' },
    });

    const view = (await ledger(owner, bookingId)).body.payments;
    assert.deepEqual(view.rentalFee.allowedActions, ['mark_refunded']);
    assert.equal((await act(owner, payments.rentalFee.id, { action: 'mark_refunded', amount: '1000', method: 'cash', mode: 'manual' })).body.error.details[0].field, 'note');
    const refunded = await act(owner, payments.rentalFee.id, { action: 'mark_refunded', amount: '1000', method: 'cash', mode: 'manual', note: 'Refunded in cash.' });
    assert.equal(refunded.body.payments.rentalFee.status, 'refunded');
    assert.equal(refunded.body.payments.rentalFee.renterAcknowledgement, 'awaiting');

    // Availability is unaffected by payment records: the dates are free again.
    const rebook = await post(otherRenter, '/api/bookings', { equipmentId: listingId, startAt: at(40), endAt: at(42) });
    assert.equal(rebook.status, 201);
  });

  test('payments cannot be recorded against a cancelled booking', async () => {
    const { bookingId, payments } = await approvedBooking({}, [50, 51]);
    await post(renter, `/api/bookings/${bookingId}/cancel`);
    const res = await act(owner, payments.rentalFee.id, paid);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'INVALID_PAYMENT_TRANSITION', 'the fee was cancelled with the booking');
  });
});
