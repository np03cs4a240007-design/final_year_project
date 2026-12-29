// Module 4 tests: booking requests, owner decisions, cancellation policy, expiry,
// price snapshots and, above all, double-booking prevention (including under concurrency).
// Accounts use the reserved @booking-test.invalid domain and are removed afterwards.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { createAccount } from '../src/services/auth.service.js';
import { todayInNepal } from '../src/utils/dates.js';

const TEST_DOMAIN = 'booking-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 100, registerLimit: 100, passwordLimit: 100 } });
const T = `bk${Date.now().toString(36)}`;
let counter = 0;
const unique = () => `${T}${(counter += 1)}`;

// --- time helpers: Nepal local times relative to today, as ISO instants with offset
function daysFromToday(days) {
  const [y, m, d] = todayInNepal().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const at = (days, time = '09:00') => `${daysFromToday(days)}T${time}:00+05:45`;
// A whole-minute instant `hours` from now.
function hoursFromNow(hours) {
  const date = new Date(Date.now() + hours * 3_600_000);
  date.setUTCSeconds(0, 0);
  date.setUTCMinutes(date.getUTCMinutes() + 1);
  return date.toISOString();
}

// --- accounts
async function signUp(role, label = role) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register')
    .send({ fullName: `Test ${label}`, email: `${label}.${unique()}@${TEST_DOMAIN}`, password: PASSWORD, role });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user };
}

async function signIn(email) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: PASSWORD });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user };
}

let owner;
let otherOwner;
let admin;
let renters = [];
let categoryId;
const listingIds = [];

async function newListing(overrides = {}) {
  const values = { rate: '500.00', deposit: '2000.00', minDays: 1, maxDays: 30, ownerId: owner.user.id, status: 'active', ...overrides };
  const [result] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, pickup_instructions, status)
     VALUES (?, ?, ?, 'Equipment used by the booking tests.', 'good', ?, ?, ?, ?, 'Lalitpur', 'Blue gate, ring twice.', ?)`,
    [values.ownerId, categoryId, `${T} item ${unique()}`, values.rate, values.deposit, values.minDays, values.maxDays, values.status],
  );
  listingIds.push(result.insertId);
  return result.insertId;
}

const book = (renter, equipmentId, startAt, endAt, extra = {}) =>
  renter.agent.post('/api/bookings').set('X-CSRF-Token', renter.csrf).send({ equipmentId, startAt, endAt, ...extra });
const act = (actor, bookingId, action, body = {}) =>
  actor.agent.post(`/api/bookings/${bookingId}/${action}`).set('X-CSRF-Token', actor.csrf).send(body);

// Inserts a booking directly (bypassing the API) to set up situations the API itself prevents.
async function insertBooking(equipmentId, renterId, { start, end, status = 'pending', expiresAt = new Date(Date.now() + 3_600_000) }) {
  const days = Math.ceil((new Date(end) - new Date(start)) / 86_400_000);
  const [result] = await pool.query(
    `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                           daily_rate, rental_amount, deposit_amount, status, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, 500.00, ?, 2000.00, ?, ?)`,
    [`Z${unique()}`.slice(-10), equipmentId, renterId, new Date(start), new Date(end), days, (500 * days).toFixed(2),
      status, status === 'pending' ? expiresAt : null],
  );
  return result.insertId;
}

before(async () => {
  const [rows] = await pool.query("SELECT id FROM categories WHERE slug = 'power-tools'");
  categoryId = rows[0].id;
  const adminEmail = `admin.${unique()}@${TEST_DOMAIN}`;
  await createAccount({ fullName: 'Test Admin', email: adminEmail, password: PASSWORD, role: 'admin' });
  [owner, otherOwner, admin, ...renters] = await Promise.all([
    signUp('owner'), signUp('owner', 'other-owner'), signIn(adminEmail),
    ...Array.from({ length: 8 }, (_, i) => signUp('renter', `renter${i}`)),
  ]);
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

describe('creating booking requests', () => {
  test('a renter requests a booking; price and deposit come from the listing', async () => {
    const listingId = await newListing();
    const res = await book(renters[0], listingId, at(10), at(12));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { booking } = res.body;
    assert.equal(booking.status, 'pending');
    assert.match(booking.reference, /^ES-[A-HJ-NP-Z2-9]{7}$/);
    assert.equal(booking.rentalDays, 2);
    assert.deepEqual(booking.pricing, {
      pricingUnit: 'day', dailyRate: '500.00', rentalDays: 2, rentalAmount: '1000.00', depositAmount: '2000.00', totalDue: '3000.00',
    });
    assert.deepEqual(booking.allowedActions, ['cancel']);
    assert.equal(booking.viewerRole, 'renter');
    assert.equal(booking.history.length, 1);
    assert.equal(booking.history[0].toStatus, 'pending');
    assert.equal(booking.pickupInstructions, null, 'pickup instructions are shared only once approved');
    assert.equal(booking.owner.phone, undefined);
  });

  test('client-supplied prices, statuses or renter ids are rejected', async () => {
    const listingId = await newListing();
    for (const extra of [{ rentalAmount: '1.00' }, { status: 'approved' }, { renterId: renters[1].user.id }, { depositAmount: '0' }]) {
      const res = await book(renters[0], listingId, at(10), at(12), extra);
      assert.equal(res.status, 400, JSON.stringify(extra));
    }
  });

  test('invalid periods are rejected with field errors', async () => {
    const listingId = await newListing({ minDays: 2, maxDays: 5 });
    const cases = [
      [at(12), at(10), 'endAt'],
      [at(12), at(12), 'endAt'],
      ['2020-01-01T09:00:00+05:45', '2020-01-02T09:00:00+05:45', 'startAt'],
      [`${daysFromToday(10)}T09:00:00`, at(12), 'startAt'],
      [`${daysFromToday(10)}T09:00:30+05:45`, at(12), 'startAt'],
      ['next tuesday', at(12), 'startAt'],
      [at(10), at(400), 'endAt'],
      [at(10), at(11), 'endAt'], // shorter than the listing's 2-day minimum
      [at(10), at(16), 'endAt'], // longer than its 5-day maximum
    ];
    for (const [startAt, endAt, field] of cases) {
      const res = await book(renters[0], listingId, startAt, endAt);
      assert.equal(res.status, 400, `${startAt} -> ${endAt}: ${JSON.stringify(res.body)}`);
      assert.ok(res.body.error.details.some((d) => d.field === field), `${startAt} -> ${endAt}: ${JSON.stringify(res.body.error.details)}`);
    }
  });

  test('unknown, inactive or draft listings cannot be booked', async () => {
    assert.equal((await book(renters[0], 999999999, at(10), at(11))).status, 404);
    for (const status of ['inactive', 'draft', 'suspended']) {
      const res = await book(renters[0], await newListing({ status }), at(10), at(11));
      assert.equal(res.status, 409, status);
      assert.equal(res.body.error.code, 'LISTING_NOT_BOOKABLE');
    }
  });

  test('owners, administrators and anonymous visitors cannot request bookings', async () => {
    const listingId = await newListing();
    assert.equal((await book(owner, listingId, at(10), at(11))).status, 403);
    assert.equal((await book(admin, listingId, at(10), at(11))).status, 403);
    assert.equal((await request(app).post('/api/bookings').send({ equipmentId: listingId, startAt: at(10), endAt: at(11) })).status, 401);
  });

  test('an owner cannot rent their own equipment, even with a renter role', async () => {
    const person = await signUp('owner', 'switcher');
    const listingId = await newListing({ ownerId: person.user.id });
    await pool.query("UPDATE users SET role = 'renter' WHERE id = ?", [person.user.id]);
    const res = await book(person, listingId, at(10), at(11));
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'OWN_LISTING');
  });
});

describe('double-booking prevention', () => {
  test('two non-overlapping bookings succeed, including back-to-back ones', async () => {
    const listingId = await newListing();
    assert.equal((await book(renters[0], listingId, at(10), at(12))).status, 201);
    // Half-open intervals: this one starts exactly when the first one ends.
    assert.equal((await book(renters[1], listingId, at(12), at(14))).status, 201);
    assert.equal((await book(renters[2], listingId, at(20), at(21))).status, 201);
  });

  test('an overlapping request is rejected and told which periods clash', async () => {
    const listingId = await newListing();
    await book(renters[0], listingId, at(10), at(12));
    const res = await book(renters[1], listingId, at(11, '18:00'), at(13));
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'BOOKING_CONFLICT');
    assert.deepEqual(res.body.error.conflicts, [{ startAt: new Date(at(10)).toISOString(), endAt: new Date(at(12)).toISOString() }]);
    assert.ok(!('id' in res.body.error.conflicts[0]), 'other bookings are not identified');
  });

  test('a request fully inside, or fully covering, an existing booking is rejected', async () => {
    const listingId = await newListing();
    await book(renters[0], listingId, at(10), at(14));
    assert.equal((await book(renters[1], listingId, at(11), at(12))).status, 409);
    assert.equal((await book(renters[2], listingId, at(9), at(15))).status, 409);
  });

  test('owner-blocked days cannot be booked', async () => {
    const listingId = await newListing();
    await pool.query('INSERT INTO equipment_blocked_dates (equipment_id, start_date, end_date, created_by) VALUES (?, ?, ?, ?)',
      [listingId, daysFromToday(15), daysFromToday(15), owner.user.id]);
    assert.equal((await book(renters[0], listingId, at(14, '20:00'), at(15, '08:00'))).status, 409);
    assert.equal((await book(renters[0], listingId, at(14, '09:00'), at(15, '00:00'))).status, 201, 'ends exactly when the block begins');
  });

  test('concurrent overlapping requests: exactly one succeeds (5 rounds)', async () => {
    for (let round = 0; round < 5; round += 1) {
      const listingId = await newListing();
      // Eight renters ask for overlapping periods at the same moment: they start between 04:00
      // and 11:00 and all end at 13:00 on day 30, so every pair overlaps.
      const periods = renters.map((_, i) => [at(30, `${String(4 + i).padStart(2, '0')}:00`), at(30, '13:00')]);
      const responses = await Promise.all(renters.map((renter, i) => book(renter, listingId, ...periods[i])));
      const statuses = responses.map((res) => res.status).sort();
      assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409, 409, 409], `round ${round}: ${JSON.stringify(responses.map((r) => r.body.error?.code))}`);

      const [[{ held }]] = await pool.query(
        "SELECT COUNT(*) AS held FROM bookings WHERE equipment_id = ? AND status IN ('pending', 'approved', 'active')", [listingId]);
      assert.equal(Number(held), 1, `round ${round}`);
    }
  });

  test('concurrent non-overlapping requests all succeed', async () => {
    const listingId = await newListing();
    const responses = await Promise.all(renters.map((renter, i) => book(renter, listingId, at(40 + i * 2), at(41 + i * 2))));
    assert.deepEqual(responses.map((res) => res.status), renters.map(() => 201));
  });

  test('concurrent approvals of overlapping requests: exactly one is approved', async () => {
    // Overlapping pending requests cannot be created through the API; insert them directly to
    // prove that approval re-checks under the lock and cannot double-confirm.
    const listingId = await newListing();
    const first = await insertBooking(listingId, renters[0].user.id, { start: at(50), end: at(52) });
    const second = await insertBooking(listingId, renters[1].user.id, { start: at(51), end: at(53) });
    const [a, b] = await Promise.all([act(owner, first, 'approve'), act(owner, second, 'approve')]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal([a, b].find((res) => res.status === 409).body.error.code, 'BOOKING_CONFLICT');

    const [[{ approved }]] = await pool.query("SELECT COUNT(*) AS approved FROM bookings WHERE equipment_id = ? AND status = 'approved'", [listingId]);
    assert.equal(Number(approved), 1);
  });

  test('approval re-checks owner blocks added after the request', async () => {
    const listingId = await newListing();
    const { body } = await book(renters[0], listingId, at(60), at(62));
    await pool.query('INSERT INTO equipment_blocked_dates (equipment_id, start_date, end_date, created_by) VALUES (?, ?, ?, ?)',
      [listingId, daysFromToday(61), daysFromToday(61), owner.user.id]);
    const res = await act(owner, body.booking.id, 'approve');
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'BOOKING_CONFLICT');
  });

  test('rejected and cancelled bookings free their dates', async () => {
    const listingId = await newListing();
    const rejected = (await book(renters[0], listingId, at(70), at(72))).body.booking;
    assert.equal((await act(owner, rejected.id, 'reject', { reason: 'Away that week.' })).status, 200);
    const replacement = await book(renters[1], listingId, at(70), at(72));
    assert.equal(replacement.status, 201, 'the rejected request no longer blocks');

    assert.equal((await act(renters[1], replacement.body.booking.id, 'cancel')).status, 200);
    assert.equal((await book(renters[2], listingId, at(71), at(72))).status, 201, 'the cancelled request no longer blocks');
  });

  test('expired requests stop blocking and can no longer be approved', async () => {
    const listingId = await newListing();
    const stale = await insertBooking(listingId, renters[0].user.id, { start: at(80), end: at(81), expiresAt: new Date(Date.now() - 60_000) });

    const view = await renters[0].agent.get(`/api/bookings/${stale}`);
    assert.equal(view.body.booking.status, 'expired');
    assert.deepEqual(view.body.booking.allowedActions, []);

    const res = await act(owner, stale, 'approve');
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'BOOKING_EXPIRED');
    const [[row]] = await pool.query('SELECT status FROM bookings WHERE id = ?', [stale]);
    assert.equal(row.status, 'expired', 'the expiry is saved even though the approval failed');

    assert.equal((await book(renters[1], listingId, at(80), at(81))).status, 201);
  });
});

describe('owner decisions and permissions', () => {
  test('the listing owner approves; contact details and pickup instructions are then shared', async () => {
    const listingId = await newListing();
    await renters[0].agent.patch('/api/users/me/profile').set('X-CSRF-Token', renters[0].csrf).send({ phone: '9811111111' });
    const { booking } = (await book(renters[0], listingId, at(90), at(92))).body;

    const before = await owner.agent.get(`/api/bookings/${booking.id}`);
    assert.deepEqual(before.body.booking.allowedActions, ['approve', 'reject']);
    assert.equal(before.body.booking.renter.phone, undefined, 'no contact details before approval');

    const res = await act(owner, booking.id, 'approve', { note: 'See you at 9.' });
    assert.equal(res.status, 200);
    assert.equal(res.body.booking.status, 'approved');
    assert.equal(res.body.booking.ownerNote, 'See you at 9.');
    assert.equal(res.body.booking.renter.phone, '9811111111');
    assert.deepEqual(res.body.booking.history.map((h) => [h.fromStatus, h.toStatus, h.by]), [[null, 'pending', 'renter'], ['pending', 'approved', 'owner']]);

    const renterView = await renters[0].agent.get(`/api/bookings/${booking.id}`);
    assert.equal(renterView.body.booking.pickupInstructions, 'Blue gate, ring twice.');
  });

  test('unauthorised approval is rejected and changes nothing', async () => {
    const listingId = await newListing();
    const { booking } = (await book(renters[0], listingId, at(100), at(101))).body;
    assert.equal((await act(renters[0], booking.id, 'approve')).status, 403, 'the renter');
    assert.equal((await act(renters[1], booking.id, 'approve')).status, 403, 'another renter');
    assert.equal((await act(otherOwner, booking.id, 'approve')).status, 404, 'another owner cannot even see it');
    assert.equal((await act(admin, booking.id, 'approve')).status, 403, 'administrators do not approve');
    assert.equal((await request(app).post(`/api/bookings/${booking.id}/approve`).send({})).status, 401, 'anonymous');
    const [[row]] = await pool.query('SELECT status FROM bookings WHERE id = ?', [booking.id]);
    assert.equal(row.status, 'pending');
  });

  test('an owner cannot approve a request they made on their own listing', async () => {
    const listingId = await newListing();
    const selfRequest = await insertBooking(listingId, owner.user.id, { start: at(110), end: at(111) });
    const res = await act(owner, selfRequest, 'approve');
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'SELF_APPROVAL');
  });

  test('only pending requests can be decided', async () => {
    const listingId = await newListing();
    const { booking } = (await book(renters[0], listingId, at(120), at(121))).body;
    await act(owner, booking.id, 'reject');
    for (const action of ['approve', 'reject']) {
      const res = await act(owner, booking.id, action);
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'INVALID_TRANSITION');
    }
  });

  test('approval is refused once the listing has been deactivated', async () => {
    const listingId = await newListing();
    const { booking } = (await book(renters[0], listingId, at(130), at(131))).body;
    await pool.query("UPDATE equipment SET status = 'inactive' WHERE id = ?", [listingId]);
    const res = await act(owner, booking.id, 'approve');
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'LISTING_NOT_BOOKABLE');
  });

  test('bookings are private to the renter, the listing owner and administrators', async () => {
    const listingId = await newListing();
    const { booking } = (await book(renters[0], listingId, at(140), at(141))).body;
    assert.equal((await renters[1].agent.get(`/api/bookings/${booking.id}`)).status, 404);
    assert.equal((await otherOwner.agent.get(`/api/bookings/${booking.id}`)).status, 404);
    assert.equal((await admin.agent.get(`/api/bookings/${booking.id}`)).status, 200);
    assert.equal((await request(app).get(`/api/bookings/${booking.id}`)).status, 401);
  });
});

describe('cancellation policy', () => {
  test('a renter can cancel a pending request, but not twice and not someone else\'s', async () => {
    const listingId = await newListing();
    const { booking } = (await book(renters[0], listingId, at(150), at(151))).body;
    assert.equal((await act(renters[1], booking.id, 'cancel')).status, 404);
    assert.equal((await act(renters[0], booking.id, 'cancel', { reason: 'Plans changed.' })).body.booking.status, 'cancelled');
    const again = await act(renters[0], booking.id, 'cancel');
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'INVALID_TRANSITION');
  });

  test('a confirmed booking can be cancelled by the renter only until 24 hours before pickup', async () => {
    const listingId = await newListing();
    const soon = (await book(renters[0], listingId, hoursFromNow(5), hoursFromNow(30))).body.booking;
    await act(owner, soon.id, 'approve');
    const late = await act(renters[0], soon.id, 'cancel');
    assert.equal(late.status, 409);
    assert.equal(late.body.error.code, 'CANCELLATION_WINDOW_CLOSED');

    const later = (await book(renters[0], listingId, at(160), at(161))).body.booking;
    const approved = (await act(owner, later.id, 'approve')).body.booking;
    assert.deepEqual(approved.allowedActions, ['cancel'], 'the owner may cancel before pickup (with a reason)');
    const renterView = (await renters[0].agent.get(`/api/bookings/${later.id}`)).body.booking;
    assert.deepEqual(renterView.allowedActions, ['cancel']);
    assert.ok(renterView.cancellationDeadline);
    assert.equal((await act(renters[0], later.id, 'cancel')).status, 200);
  });

  test('an owner cancels a confirmed booking only with a reason, and rejects (not cancels) pending ones', async () => {
    const listingId = await newListing();
    const pending = (await book(renters[0], listingId, at(170), at(171))).body.booking;
    const wrongAction = await act(owner, pending.id, 'cancel', { reason: 'x' });
    assert.equal(wrongAction.body.error.code, 'USE_REJECT');

    await act(owner, pending.id, 'approve');
    const noReason = await act(owner, pending.id, 'cancel');
    assert.equal(noReason.status, 400);
    assert.equal(noReason.body.error.details[0].field, 'reason');
    const res = await act(owner, pending.id, 'cancel', { reason: 'The drill broke.' });
    assert.equal(res.status, 200);
    assert.equal(res.body.booking.history.at(-1).note, 'The drill broke.');
  });

  test('an administrator can cancel with a reason, and the action is audit-logged', async () => {
    const listingId = await newListing();
    const { booking } = (await book(renters[0], listingId, at(180), at(181))).body;
    assert.equal((await act(admin, booking.id, 'cancel')).status, 400);
    assert.equal((await act(admin, booking.id, 'cancel', { reason: 'Fraud report under review.' })).status, 200);
    const [logs] = await pool.query("SELECT action FROM admin_audit_logs WHERE target_type = 'booking' AND target_id = ?", [booking.id]);
    assert.deepEqual(logs.map((log) => log.action), ['booking.cancel']);
  });
});

describe('snapshots and lists', () => {
  test('editing the listing price later does not change an existing booking', async () => {
    const listingId = await newListing();
    const { booking } = (await book(renters[0], listingId, at(190), at(193))).body;
    await pool.query("UPDATE equipment SET rental_rate = '999.00', deposit_amount = '9999.00' WHERE id = ?", [listingId]);
    const view = (await renters[0].agent.get(`/api/bookings/${booking.id}`)).body.booking;
    assert.equal(view.pricing.dailyRate, '500.00');
    assert.equal(view.pricing.rentalAmount, '1500.00');
    assert.equal(view.pricing.depositAmount, '2000.00');
  });

  test('renters see only their bookings; owners see requests on their listings', async () => {
    const listingId = await newListing();
    const mine = (await book(renters[3], listingId, at(200), at(201))).body.booking;
    await book(renters[4], listingId, at(202), at(203));

    const renterList = await renters[3].agent.get('/api/bookings/mine');
    assert.equal(renterList.status, 200);
    assert.ok(renterList.body.items.every((item) => item.renter.id === renters[3].user.id));
    assert.ok(renterList.body.items.some((item) => item.id === mine.id));

    const ownerList = await owner.agent.get('/api/owner/bookings').query({ status: 'pending' });
    const fromThisListing = ownerList.body.items.filter((item) => item.equipment.id === listingId);
    assert.equal(fromThisListing.length, 2);
    assert.ok(fromThisListing.every((item) => item.allowedActions.join() === 'approve,reject'));

    const otherList = await otherOwner.agent.get('/api/owner/bookings');
    assert.ok(!otherList.body.items.some((item) => item.equipment.id === listingId));

    assert.equal((await owner.agent.get('/api/bookings/mine')).status, 403);
    assert.equal((await renters[3].agent.get('/api/owner/bookings')).status, 403);
    assert.equal((await owner.agent.get('/api/owner/bookings').query({ status: 'nonsense' })).status, 400);
  });
});
