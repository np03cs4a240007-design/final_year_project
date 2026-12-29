// Security deposit hold, release and refund workflow:
//   - normal return and refund (verified return + owner inspection required first)
//   - damaged equipment (automatic review, no automatic deduction, authorised decision)
//   - cancelled booking (release without a return)
//   - failed refund (and retry)
//   - repeated / simultaneous refund requests (no duplicates)
//   - unauthorised releases and decisions; simulated refunds labelled as test data
// Accounts use the reserved @deposit-test.invalid domain and are removed afterwards.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { createAccount } from '../src/services/auth.service.js';
import { deleteDepositAndConditionData, inspect } from './helpers/fixtures.js';

const TEST_DOMAIN = 'deposit-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 1000, registerLimit: 1000, handoverLimit: 1000, handoverCodeLimit: 1000 } });
const T = `dp${Date.now().toString(36)}`;
let counter = 0;
const unique = () => `${T}${(counter += 1)}`;

let owner;
let renter;
let otherRenter;
let admin;
let categoryId;
const listingIds = [];

async function signUp(role, label = role) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ fullName: `Test ${label}`, email: `${label}.${unique()}@${TEST_DOMAIN}`, password: PASSWORD, role });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user };
}
const post = (actor, url, body = {}) => actor.agent.post(url).set('X-CSRF-Token', actor.csrf).send(body);
const act = (actor, recordId, body) => post(actor, `/api/payments/${recordId}/actions`, body);
const ledger = async (actor, bookingId) => (await actor.agent.get(`/api/bookings/${bookingId}/payments`)).body.payments;

// A booking in the given status with its deposit HELD (recorded in `mode`), inserted directly
// where the API would need real time to pass. Pickup and return of 'returned' bookings go
// through the real QR handover.
async function bookingWithHeldDeposit({ mode = 'manual', through = 'returned' } = {}) {
  const [listing] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, status)
     VALUES (?, ?, ?, 'Equipment used by the deposit tests.', 'good', 500.00, 2000.00, 1, 30, 'Lalitpur', 'active')`,
    [owner.user.id, categoryId, `${T} item ${unique()}`],
  );
  listingIds.push(listing.insertId);
  const startMinutes = through === 'future' ? 3 * 1440 : -30;
  const [booking] = await pool.query(
    `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days, daily_rate, rental_amount, deposit_amount, status)
     VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, UTC_TIMESTAMP() + INTERVAL ? MINUTE + INTERVAL 2 DAY, 2, 500.00, 1000.00, 2000.00, 'approved')`,
    [`D${unique()}`.slice(-10), listing.insertId, renter.user.id, startMinutes, startMinutes],
  );
  const bookingId = booking.insertId;
  const records = await ledger(owner, bookingId);
  assert.equal((await act(owner, records.deposit.id, { action: 'mark_held', amount: '2000.00', method: 'cash', mode })).status, 200);
  if (through === 'returned') {
    for (let i = 0; i < 2; i += 1) {
      const code = await post(renter, `/api/bookings/${bookingId}/handover/code`);
      assert.equal((await post(owner, '/api/handovers/confirm', { token: code.body.handoverCode.qrPayload })).status, 201);
    }
  }
  return { bookingId, depositId: records.deposit.id, feeId: records.rentalFee.id };
}

async function depositRow(id) {
  const [[row]] = await pool.query('SELECT status, retained_amount, renter_acknowledgement FROM payment_records WHERE id = ?', [id]);
  return row;
}
async function refunds(id) {
  const [rows] = await pool.query('SELECT amount, deduction, mode, status, provider_reference, failure_reason, completed_at FROM deposit_refunds WHERE payment_record_id = ? ORDER BY id', [id]);
  return rows;
}

before(async () => {
  categoryId = (await pool.query("SELECT id FROM categories WHERE slug = 'power-tools'"))[0][0].id;
  const adminEmail = `admin.${unique()}@${TEST_DOMAIN}`;
  await createAccount({ fullName: 'Test Admin', email: adminEmail, password: PASSWORD, role: 'admin' });
  [owner, renter, otherRenter] = await Promise.all([signUp('owner'), signUp('renter'), signUp('renter', 'other-renter')]);
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email: adminEmail, password: PASSWORD });
  admin = { agent, csrf: res.body.csrfToken, user: res.body.user };
});

after(async () => {
  const like = `%@${TEST_DOMAIN}`;
  try {
    if (listingIds.length > 0) {
      const byBooking = (table) => `DELETE x FROM ${table} x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)`;
      await deleteDepositAndConditionData(pool, listingIds);
      await pool.query(byBooking('handover_rejections'), [listingIds]);
      await pool.query(byBooking('handover_events'), [listingIds]);
      await pool.query(byBooking('handover_tokens'), [listingIds]);
      await pool.query(`DELETE ev FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id
                        JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`, [listingIds]);
      await pool.query(byBooking('payment_records'), [listingIds]);
      await pool.query(byBooking('booking_status_history'), [listingIds]);
      await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [listingIds]);
      await pool.query('DELETE FROM equipment WHERE id IN (?)', [listingIds]);
    }
    await pool.query('DELETE l FROM admin_audit_logs l JOIN users u ON u.id = l.admin_id WHERE u.email LIKE ?', [like]);
    await pool.query('DELETE FROM users WHERE email LIKE ?', [like]);
  } finally {
    await pool.end();
  }
});

describe('normal return and refund', () => {
  test('the deposit is refunded only after a verified return AND the owner inspection; then the booking completes', async () => {
    const { bookingId, depositId, feeId } = await bookingWithHeldDeposit();
    await act(owner, feeId, { action: 'mark_paid', amount: '1000.00', method: 'cash', mode: 'manual' });

    // Returned by QR, but not inspected yet.
    let view = (await ledger(owner, bookingId)).deposit;
    assert.equal(view.releaseBlocker.code, 'INSPECTION_REQUIRED');
    assert.ok(!view.allowedActions.includes('release_deposit'));
    assert.equal((await act(owner, depositId, { action: 'release_deposit' })).body.error.code, 'INSPECTION_REQUIRED');
    // A renter's own report is not the owner's inspection.
    assert.equal((await inspect(renter, bookingId, { notes: 'I returned it in good shape.' })).status, 201);
    assert.equal((await act(owner, depositId, { action: 'release_deposit' })).body.error.code, 'INSPECTION_REQUIRED');

    assert.equal((await inspect(owner, bookingId)).status, 201);
    view = (await ledger(owner, bookingId)).deposit;
    assert.deepEqual([view.releaseBlocker, view.inspection.grade, view.refundableAmount], [null, 'good', '2000.00']);

    const started = await act(owner, depositId, { action: 'release_deposit' });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.payments.deposit.status, 'refund_pending');
    assert.equal(started.body.payments.bookingStatus, 'returned', 'not complete until the refund is confirmed');

    assert.equal((await act(owner, depositId, { action: 'complete_refund', outcome: 'succeeded' })).body.error.details[0].field, 'method',
      'a manual refund records how the money went back');
    const done = await act(owner, depositId, { action: 'complete_refund', outcome: 'succeeded', method: 'bank_transfer', reference: 'TXN-77812' });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const deposit = done.body.payments.deposit;
    assert.deepEqual([deposit.status, deposit.returnedAmount, deposit.renterAcknowledgement], ['returned', '2000.00', 'awaiting']);
    assert.deepEqual(deposit.refunds.map((r) => [r.amount, r.mode, r.status, r.reference]), [['2000.00', 'manual', 'succeeded', 'TXN-77812']]);
    assert.ok(deposit.refunds[0].initiatedAt && deposit.refunds[0].completedAt);
    assert.equal(done.body.payments.bookingStatus, 'completed');
    assert.deepEqual(done.body.payments.history.filter((h) => h.component === 'security_deposit').map((h) => h.action),
      ['created', 'mark_held', 'release_deposit', 'refund_succeeded']);

    // The renter confirms they received it.
    assert.equal((await act(renter, depositId, { action: 'confirm_receipt' })).body.payments.deposit.renterAcknowledgement, 'confirmed');
  });

  test('a renter cannot release a deposit or confirm a refund; outsiders cannot see it', async () => {
    const { bookingId, depositId } = await bookingWithHeldDeposit();
    await inspect(owner, bookingId);
    for (const body of [{ action: 'release_deposit' }, { action: 'complete_refund', outcome: 'succeeded', method: 'cash' }, { action: 'decide_claim', deductionAmount: '0', note: 'Nope.' }]) {
      const res = await act(renter, depositId, body);
      assert.deepEqual([res.status, res.body.error.code], [403, 'PAYMENT_ACTION_FORBIDDEN'], body.action);
    }
    assert.equal((await act(otherRenter, depositId, { action: 'release_deposit' })).status, 404);
    assert.equal((await depositRow(depositId)).status, 'held');

    // An administrator may start a refund, but never confirm its result (that would be a
    // payment confirmation nobody gave): only the owner who returns the money records it.
    assert.equal((await act(admin, depositId, { action: 'release_deposit', note: 'Owner unreachable; starting the refund.' })).status, 200);
    for (const outcome of ['succeeded', 'failed']) {
      const res = await act(admin, depositId, { action: 'complete_refund', outcome, method: 'cash', note: 'Admin says it went through.' });
      assert.deepEqual([res.status, res.body.error.code], [403, 'PAYMENT_ACTION_FORBIDDEN'], outcome);
    }
    assert.equal((await depositRow(depositId)).status, 'refund_pending');
    assert.deepEqual((await refunds(depositId)).map((r) => r.status), ['pending']);
  });

  test('a deposit is never released while the item is still out, whatever the renter says', async () => {
    const { bookingId, depositId } = await bookingWithHeldDeposit({ through: 'active-only' });
    const code = await post(renter, `/api/bookings/${bookingId}/handover/code`);
    await post(owner, '/api/handovers/confirm', { token: code.body.handoverCode.qrPayload }); // picked up, not returned
    // The renter records an after-return report while the item is still with them.
    assert.equal((await inspect(renter, bookingId, { notes: 'Returning it today, all fine.' })).status, 201);
    const res = await act(owner, depositId, { action: 'release_deposit' });
    assert.deepEqual([res.status, res.body.error.code], [409, 'RETURN_NOT_VERIFIED']);
  });
});

describe('damaged equipment', () => {
  test('a damaged inspection puts the deposit under review; nothing is deducted until the renter agrees to an amount', async () => {
    const { bookingId, depositId } = await bookingWithHeldDeposit();
    const report = await inspect(owner, bookingId, { grade: 'damaged', notes: 'Cracked battery cover, see photo.' });
    assert.equal(report.status, 201);
    let deposit = (await ledger(owner, bookingId)).deposit;
    assert.equal(deposit.status, 'under_review');
    assert.deepEqual([deposit.claims.length, deposit.claims[0].reason, deposit.claims[0].status, deposit.claims[0].conditionReportId],
      [1, 'damage', 'open', report.body.report.id]);
    assert.equal(deposit.retainedAmount, null, 'no automatic deduction');
    assert.equal((await act(owner, depositId, { action: 'release_deposit' })).body.error.code, 'INVALID_PAYMENT_TRANSITION');

    // The owner proposes; the renter must confirm the exact amount.
    assert.equal((await act(owner, depositId, { action: 'propose_deduction', deductionAmount: '2500', note: 'Too much.' })).status, 400);
    assert.equal((await act(owner, depositId, { action: 'propose_deduction', deductionAmount: '600', note: 'Replacement cover quote: Rs. 600.' })).status, 200);
    assert.equal((await act(owner, depositId, { action: 'accept_deduction', deductionAmount: '600' })).status, 403, 'only the renter accepts');
    const stale = await act(renter, depositId, { action: 'accept_deduction', deductionAmount: '500' });
    assert.deepEqual([stale.status, stale.body.error.code], [409, 'PROPOSAL_CHANGED']);
    const agreed = await act(renter, depositId, { action: 'accept_deduction', deductionAmount: '600', note: 'Agreed, the cover cracked when I dropped it.' });
    assert.equal(agreed.status, 200, JSON.stringify(agreed.body));
    deposit = agreed.body.payments.deposit;
    assert.deepEqual([deposit.status, deposit.agreedDeduction, deposit.refundableAmount, deposit.claims[0].status, deposit.claims[0].resolution],
      ['held', '600.00', '1400.00', 'agreed', 'renter_accepted']);

    await act(owner, depositId, { action: 'release_deposit' });
    const done = await act(owner, depositId, { action: 'complete_refund', outcome: 'succeeded', method: 'cash' });
    deposit = done.body.payments.deposit;
    assert.deepEqual([deposit.status, deposit.retainedAmount, deposit.returnedAmount], ['partially_retained', '600.00', '1400.00']);
    assert.deepEqual((await refunds(depositId)).map((r) => [r.amount, r.deduction, r.status]), [['1400.00', '600.00', 'succeeded']]);
  });

  test('an owner cannot deduct on their own: without the renter, an administrator decides (audited)', async () => {
    const { bookingId, depositId } = await bookingWithHeldDeposit();
    await inspect(owner, bookingId);
    const claim = await act(owner, depositId, { action: 'open_claim', claimReason: 'missing_item', note: 'The second battery was not returned.' });
    assert.equal(claim.body.payments.deposit.status, 'under_review');
    assert.equal((await act(owner, depositId, { action: 'decide_claim', deductionAmount: '900', note: 'Keeping it.' })).status, 403);
    assert.equal((await act(admin, depositId, { action: 'decide_claim', deductionAmount: '900' })).status, 400, 'a note is required');
    const decided = await act(admin, depositId, { action: 'decide_claim', deductionAmount: '900', note: 'Battery confirmed missing from the return photos; replacement cost Rs. 900.' });
    assert.equal(decided.status, 200, JSON.stringify(decided.body));
    assert.deepEqual([decided.body.payments.deposit.status, decided.body.payments.deposit.agreedDeduction], ['held', '900.00']);
    const [logs] = await pool.query("SELECT action, reason FROM admin_audit_logs WHERE target_type = 'payment_record' AND target_id = ?", [depositId]);
    assert.deepEqual(logs.map((l) => l.action), ['payment.decide_claim']);
  });

  test('a decision to keep the whole deposit closes it without a refund; a withdrawn claim means a full refund', async () => {
    const whole = await bookingWithHeldDeposit();
    await inspect(owner, whole.bookingId, { grade: 'unusable', notes: 'Motor burnt out; does not start.' });
    const res = await act(admin, whole.depositId, { action: 'decide_claim', deductionAmount: '2000', note: 'Repair estimate exceeds the deposit.' });
    assert.deepEqual([res.body.payments.deposit.status, res.body.payments.deposit.returnedAmount], ['retained', '0.00']);
    assert.equal((await act(owner, whole.depositId, { action: 'release_deposit' })).body.error.code, 'INVALID_PAYMENT_TRANSITION');
    assert.deepEqual(await refunds(whole.depositId), []);

    const withdrawn = await bookingWithHeldDeposit();
    await inspect(owner, withdrawn.bookingId, { grade: 'damaged', notes: 'Scratch on the casing.' });
    await act(owner, withdrawn.depositId, { action: 'withdraw_claim', note: 'Scratch was there before; see the pickup photos.' });
    await act(owner, withdrawn.depositId, { action: 'release_deposit' });
    const [refund] = await refunds(withdrawn.depositId);
    assert.deepEqual([refund.amount, refund.deduction], ['2000.00', '0.00']);
  });
});

describe('cancelled booking', () => {
  test('a held deposit on a cancelled booking is released without a return or inspection', async () => {
    const { bookingId, depositId, feeId } = await bookingWithHeldDeposit({ through: 'future' });
    assert.equal((await act(owner, depositId, { action: 'release_deposit' })).body.error.code, 'RENTAL_NOT_ENDED');
    assert.equal((await post(renter, `/api/bookings/${bookingId}/cancel`, { reason: 'Plans changed.' })).status, 200);
    const view = await ledger(owner, bookingId);
    assert.deepEqual([view.rentalFee.status, view.deposit.status, view.deposit.releaseBlocker], ['cancelled', 'held', null]);
    const res = await act(owner, depositId, { action: 'release_deposit' });
    assert.equal(res.body.payments.deposit.status, 'refund_pending');
    assert.equal((await act(owner, depositId, { action: 'complete_refund', outcome: 'succeeded', method: 'cash' })).body.payments.deposit.status, 'returned');
    assert.equal((await act(owner, feeId, { action: 'mark_paid', amount: '1000.00', method: 'cash', mode: 'manual' })).status, 409);
  });
});

describe('failed and repeated refunds', () => {
  test('a failed refund is recorded with its reason and can be retried; the deposit is not returned until one succeeds', async () => {
    const { bookingId, depositId } = await bookingWithHeldDeposit({ mode: 'simulated' });
    await inspect(owner, bookingId);
    await act(owner, depositId, { action: 'release_deposit' });
    assert.equal((await act(owner, depositId, { action: 'complete_refund', outcome: 'failed' })).body.error.details[0].field, 'note');
    const failed = await act(owner, depositId, { action: 'complete_refund', outcome: 'failed', note: 'Simulated provider: account closed.' });
    assert.equal(failed.body.payments.deposit.status, 'refund_failed');
    assert.equal(failed.body.payments.bookingStatus, 'returned', 'not complete');

    const retry = await act(owner, depositId, { action: 'release_deposit' });
    assert.equal(retry.body.payments.deposit.status, 'refund_pending');
    const ok = await act(owner, depositId, { action: 'complete_refund', outcome: 'succeeded' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const rows = await refunds(depositId);
    assert.deepEqual(rows.map((r) => [r.mode, r.status]), [['simulated', 'failed'], ['simulated', 'succeeded']]);
    assert.equal(rows[0].failure_reason, 'Simulated provider: account closed.');
    assert.match(rows[1].provider_reference, /^SIM-[0-9A-F]{8}$/, 'simulated references are labelled as test data');
    assert.equal(ok.body.payments.deposit.recordingMode, 'simulated');
  });

  test('repeated and simultaneous refund requests never create a second refund', async () => {
    const { bookingId, depositId } = await bookingWithHeldDeposit();
    await inspect(owner, bookingId);
    const results = await Promise.all([
      act(owner, depositId, { action: 'release_deposit' }),
      act(owner, depositId, { action: 'release_deposit' }),
      act(admin, depositId, { action: 'release_deposit', note: 'Releasing on behalf of the owner.' }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
    for (const res of results.filter((r) => r.status === 409)) assert.equal(res.body.error.code, 'REFUND_ALREADY_STARTED');
    assert.equal((await refunds(depositId)).length, 1);

    const completions = await Promise.all([
      act(owner, depositId, { action: 'complete_refund', outcome: 'succeeded', method: 'cash' }),
      act(owner, depositId, { action: 'complete_refund', outcome: 'succeeded', method: 'cash' }),
    ]);
    assert.deepEqual(completions.map((r) => r.status).sort(), [200, 409]);
    const again = await act(owner, depositId, { action: 'release_deposit' });
    assert.deepEqual([again.status, again.body.error.code], [409, 'REFUND_ALREADY_STARTED']);
    assert.match(again.body.error.message, /already been refunded/);
    const rows = await refunds(depositId);
    assert.deepEqual(rows.map((r) => r.status), ['succeeded']);
    // The database itself refuses a second active refund for the same deposit.
    await assert.rejects(pool.query(
      `INSERT INTO deposit_refunds (payment_record_id, booking_id, amount, mode, initiated_by, initiated_at)
       VALUES (?, ?, 2000.00, 'manual', ?, UTC_TIMESTAMP(3))`, [depositId, bookingId, owner.user.id],
    ), /uq_deposit_refunds_active/);
  });

  test('card numbers and invented fields are refused on refund records', async () => {
    const { bookingId, depositId } = await bookingWithHeldDeposit();
    await inspect(owner, bookingId);
    await act(owner, depositId, { action: 'release_deposit' });
    for (const body of [{ reference: '4111 1111 1111 1111' }, { cardNumber: '4111111111111111' }, { status: 'returned' }, { refundAmount: '5000' }]) {
      const res = await act(owner, depositId, { action: 'complete_refund', outcome: 'succeeded', method: 'cash', ...body });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal((await depositRow(depositId)).status, 'refund_pending', 'nothing was recorded');
    // An `amount` sent by the client is ignored: the refund amount comes from the deposit and any decision.
    const done = await act(owner, depositId, { action: 'complete_refund', outcome: 'succeeded', method: 'cash', amount: '5000' });
    assert.equal(done.status, 200);
    const [refund] = await refunds(depositId);
    assert.deepEqual([refund.amount, refund.status], ['2000.00', 'succeeded']);
  });
});
