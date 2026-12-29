// Theme preference on the account, the owner's availability (blocked dates) and the owner's
// list of payment records.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { todayInNepal } from '../src/utils/dates.js';

const TEST_DOMAIN = 'owner-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, loginLimit: 100, registerLimit: 100 } });
const T = `ow${Date.now().toString(36)}`;
let counter = 0;
const unique = () => `${T}${(counter += 1)}`;

let owner;
let otherOwner;
let renter;
let listingId;

function day(offset) {
  const [y, m, d] = todayInNepal().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}
const at = (offset, time = '09:00') => `${day(offset)}T${time}:00+05:45`;

async function signUp(role) {
  const agent = request.agent(app);
  const email = `${role}.${unique()}@${TEST_DOMAIN}`;
  const res = await agent.post('/api/auth/register').send({ fullName: `Owner test ${role}`, email, password: PASSWORD, role });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user, email };
}
const send = (actor, method, url, body) => actor.agent[method](url).set('X-CSRF-Token', actor.csrf).send(body);

before(async () => {
  owner = await signUp('owner');
  otherOwner = await signUp('owner');
  renter = await signUp('renter');
  const [[category]] = await pool.query("SELECT id FROM categories WHERE slug = 'power-tools'");
  const [result] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, status)
     VALUES (?, ?, ?, 'Owner workspace test listing.', 'good', '500.00', '1000.00', 1, 30, 'Lalitpur', 'active')`,
    [owner.user.id, category.id, `${T} drill`],
  );
  listingId = result.insertId;
});

after(async () => {
  try {
    await pool.query('DELETE ev FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id = ?', [listingId]);
    await pool.query('DELETE r FROM payment_records r JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id = ?', [listingId]);
    await pool.query('DELETE h FROM booking_status_history h JOIN bookings b ON b.id = h.booking_id WHERE b.equipment_id = ?', [listingId]);
    await pool.query('DELETE FROM bookings WHERE equipment_id = ?', [listingId]);
    await pool.query('DELETE FROM equipment_blocked_dates WHERE equipment_id = ?', [listingId]);
    await pool.query('DELETE FROM equipment WHERE id = ?', [listingId]);
  } finally {
    await pool.query('DELETE FROM users WHERE email LIKE ?', [`%@${TEST_DOMAIN}`]);
    await pool.end();
  }
});

describe('theme preference', () => {
  test('defaults to system, is saved to the account and returned after a new login', async () => {
    assert.deepEqual(renter.user.preferences, { theme: 'system' });
    const saved = await send(renter, 'patch', '/api/users/me/preferences', { theme: 'dark' });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.user.preferences, { theme: 'dark' });
    // Another device: a fresh login gets the same preference.
    const login = await request(app).post('/api/auth/login').send({ email: renter.email, password: PASSWORD });
    assert.deepEqual(login.body.user.preferences, { theme: 'dark' });
    const me = await renter.agent.get('/api/auth/me');
    assert.equal(me.body.user.preferences.theme, 'dark');
  });

  test('only light, dark or system; only for the signed-in user; CSRF required', async () => {
    assert.equal((await send(renter, 'patch', '/api/users/me/preferences', { theme: 'purple' })).status, 400);
    assert.equal((await send(renter, 'patch', '/api/users/me/preferences', { theme: 'light', userId: owner.user.id })).status, 400);
    assert.equal((await request(app).patch('/api/users/me/preferences').send({ theme: 'light' })).status, 401);
    assert.equal((await renter.agent.patch('/api/users/me/preferences').send({ theme: 'light' })).status, 403);
  });
});

describe('owner availability (blocked dates)', () => {
  const blocks = (actor, id = listingId) => `/api/owner/equipment/${id}/blocked-dates`;

  test('the owner blocks dates; they make the listing unavailable for bookings', async () => {
    const res = await send(owner, 'post', blocks(owner), { startDate: day(10), endDate: day(12), reason: 'Servicing' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.blocks.length, 1);
    assert.deepEqual([res.body.blocks[0].startDate, res.body.blocks[0].endDate, res.body.blocks[0].reason], [day(10), day(12), 'Servicing']);
    const booking = await send(renter, 'post', '/api/bookings', { equipmentId: listingId, startAt: at(11), endAt: at(13) });
    assert.equal(booking.status, 409);
  });

  test('refuses past dates, reversed ranges, overlapping blocks and confirmed bookings; counts pending requests', async () => {
    assert.equal((await send(owner, 'post', blocks(owner), { startDate: day(-1), endDate: day(1) })).status, 400);
    assert.equal((await send(owner, 'post', blocks(owner), { startDate: day(5), endDate: day(4) })).status, 400);
    const overlap = await send(owner, 'post', blocks(owner), { startDate: day(12), endDate: day(14) });
    assert.deepEqual([overlap.status, overlap.body.error.code], [409, 'BLOCK_OVERLAP']);

    const confirmed = await send(renter, 'post', '/api/bookings', { equipmentId: listingId, startAt: at(20), endAt: at(22) });
    assert.equal(confirmed.status, 201, JSON.stringify(confirmed.body));
    await send(owner, 'post', `/api/bookings/${confirmed.body.booking.id}/approve`, {});
    const onBooking = await send(owner, 'post', blocks(owner), { startDate: day(21), endDate: day(21) });
    assert.deepEqual([onBooking.status, onBooking.body.error.code], [409, 'BOOKED_DURING_BLOCK']);

    const pending = await send(renter, 'post', '/api/bookings', { equipmentId: listingId, startAt: at(30), endAt: at(31) });
    assert.equal(pending.status, 201);
    const overPending = await send(owner, 'post', blocks(owner), { startDate: day(30), endDate: day(30) });
    assert.equal(overPending.status, 201);
    assert.equal(overPending.body.pendingRequestsAffected, 1);
    // The pending request can no longer be approved.
    const approve = await send(owner, 'post', `/api/bookings/${pending.body.booking.id}/approve`, {});
    assert.equal(approve.status, 409);
  });

  test('only the owner manages blocks; ended blocks are kept', async () => {
    assert.equal((await send(otherOwner, 'post', blocks(otherOwner), { startDate: day(50), endDate: day(51) })).status, 403);
    assert.equal((await send(renter, 'post', blocks(renter), { startDate: day(50), endDate: day(51) })).status, 403);
    assert.equal((await otherOwner.agent.get(blocks(otherOwner))).status, 403);

    const list = await owner.agent.get(blocks(owner));
    const block = list.body.blocks.find((b) => b.startDate === day(10));
    assert.equal((await send(otherOwner, 'delete', `${blocks(otherOwner)}/${block.id}`)).status, 403);
    const removed = await send(owner, 'delete', `${blocks(owner)}/${block.id}`);
    assert.equal(removed.status, 200);
    assert.ok(!removed.body.blocks.some((b) => b.id === block.id));

    const [old] = await pool.query(
      'INSERT INTO equipment_blocked_dates (equipment_id, start_date, end_date, reason, created_by) VALUES (?, ?, ?, ?, ?)',
      [listingId, day(-10), day(-8), 'Past', owner.user.id],
    );
    const ended = await send(owner, 'delete', `${blocks(owner)}/${old.insertId}`);
    assert.deepEqual([ended.status, ended.body.error.code], [409, 'BLOCK_ENDED']);
  });
});

describe('owner payment records', () => {
  test('lists the fee and deposit records of bookings on the owner’s listings only', async () => {
    const mine = await owner.agent.get('/api/owner/payments');
    assert.equal(mine.status, 200);
    assert.equal(mine.body.total, 2); // the confirmed booking above: fee + deposit
    assert.ok(mine.body.items.every((item) => item.equipment.id === listingId && item.renter.fullName));
    const deposits = await owner.agent.get('/api/owner/payments?component=security_deposit');
    assert.deepEqual(deposits.body.items.map((i) => i.component), ['security_deposit']);
    const others = await otherOwner.agent.get('/api/owner/payments');
    assert.equal(others.body.total, 0);
    assert.equal((await renter.agent.get('/api/owner/payments')).status, 403);
    assert.equal((await owner.agent.get('/api/owner/payments?status=nonsense')).status, 400);
  });
});
