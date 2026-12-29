// Module 8 tests: ratings and reviews tied to genuine completed rentals. Eligibility,
// duplicates, ownership, rating validation, isolation from booking/payment state,
// averages from stored reviews, and audited administrator moderation.
// Accounts use the reserved @review-test.invalid domain and are removed afterwards.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { deleteDepositAndConditionData, inspect } from './helpers/fixtures.js';
import { createAccount } from '../src/services/auth.service.js';

const TEST_DOMAIN = 'review-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 100, registerLimit: 100, passwordLimit: 100, handoverLimit: 1000, handoverCodeLimit: 1000 } });
const T = `rv${Date.now().toString(36)}`;
let counter = 0;
const unique = () => `${T}${(counter += 1)}`;

async function signUp(role, label = role, fullName = `Test ${label}`) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register')
    .send({ fullName, email: `${label}.${unique()}@${TEST_DOMAIN}`, password: PASSWORD, role });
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

async function newListing(ownerId = owner.user.id) {
  const [result] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, status)
     VALUES (?, ?, ?, 'Equipment used by the review tests.', 'good', 500.00, 2000.00, 1, 30, 'Lalitpur', 'active')`,
    [ownerId, categoryId, `${T} item ${unique()}`],
  );
  listingIds.push(result.insertId);
  return result.insertId;
}

// A booking in any status, inserted directly (with a 'completed' history row when completed,
// `completedDaysAgo` days ago). Payment records are created as the app does, on the ledger view.
async function insertBooking({ listingId, status = 'completed', renterId = renter.user.id, completedDaysAgo = 1, startMinutes = -4 * 1440 } = {}) {
  const equipmentId = listingId ?? await newListing();
  const [result] = await pool.query(
    `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                           daily_rate, rental_amount, deposit_amount, status, expires_at)
     VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, UTC_TIMESTAMP() + INTERVAL ? MINUTE + INTERVAL 2 DAY, 2, 500.00, 1000.00, 2000.00, ?,
             IF(? = 'pending', UTC_TIMESTAMP() + INTERVAL 1 HOUR, NULL))`,
    [`R${unique()}`.slice(-10), equipmentId, renterId, startMinutes, startMinutes, status, status],
  );
  if (status === 'completed') {
    await pool.query(
      `INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by, note, created_at)
       VALUES (?, 'returned', 'completed', NULL, 'Inserted by the review tests.', UTC_TIMESTAMP(3) - INTERVAL ? DAY)`,
      [result.insertId, completedDaysAgo],
    );
  }
  return { bookingId: result.insertId, listingId: equipmentId };
}

const post = (actor, url, body = {}) => actor.agent.post(url).set('X-CSRF-Token', actor.csrf).send(body);
const review = (actor, bookingId, body) => post(actor, `/api/bookings/${bookingId}/reviews`, body);
const moderate = (actor, reviewId, body) => post(actor, `/api/admin/reviews/${reviewId}/moderation`, body);
const listingReviews = (equipmentId, agent = request(app)) => agent.get(`/api/equipment/${equipmentId}/reviews`);

before(async () => {
  const [rows] = await pool.query("SELECT id FROM categories WHERE slug = 'power-tools'");
  categoryId = rows[0].id;
  const adminEmail = `admin.${unique()}@${TEST_DOMAIN}`;
  await createAccount({ fullName: 'Test Admin', email: adminEmail, password: PASSWORD, role: 'admin' });
  [owner, otherOwner, renter, otherRenter] = await Promise.all([
    signUp('owner'), signUp('owner', 'other-owner'), signUp('renter', 'renter', 'Sita Kumari Rai'), signUp('renter', 'other-renter'),
  ]);
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email: adminEmail, password: PASSWORD });
  admin = { agent, csrf: res.body.csrfToken, user: res.body.user };
});

after(async () => {
  const like = `%@${TEST_DOMAIN}`;
  if (listingIds.length > 0) {
    const byBooking = (table) => `DELETE x FROM ${table} x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)`;
    await pool.query(`DELETE m FROM review_moderation_events m JOIN reviews r ON r.id = m.review_id WHERE r.equipment_id IN (?)`, [listingIds]);
    await pool.query('DELETE FROM reviews WHERE equipment_id IN (?)', [listingIds]);
    await pool.query(byBooking('handover_rejections'), [listingIds]);
    await pool.query(byBooking('handover_events'), [listingIds]);
    await pool.query(byBooking('handover_tokens'), [listingIds]);
    await deleteDepositAndConditionData(pool, listingIds);
    await pool.query(`DELETE ev FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id
                      JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`, [listingIds]);
    await pool.query(byBooking('payment_records'), [listingIds]);
    await pool.query(byBooking('booking_status_history'), [listingIds]);
    await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [listingIds]);
    await pool.query('DELETE FROM equipment WHERE id IN (?)', [listingIds]);
  }
  await pool.query('DELETE r FROM handover_rejections r JOIN users u ON u.id = r.attempted_by WHERE u.email LIKE ?', [like]);
  await pool.query('DELETE l FROM admin_audit_logs l JOIN users u ON u.id = l.admin_id WHERE u.email LIKE ?', [like]);
  await pool.query('DELETE FROM users WHERE email LIKE ?', [like]);
  await pool.end();
});

describe('eligible reviews', () => {
  test('a renter who completed a real rental (QR pickup, QR return, settled payments) reviews the equipment and the owner', async () => {
    const { bookingId, listingId } = await insertBooking({ status: 'approved', startMinutes: -30 });
    const handover = async () => {
      const code = await post(renter, `/api/bookings/${bookingId}/handover/code`);
      assert.equal((await post(owner, '/api/handovers/confirm', { token: code.body.handoverCode.qrPayload })).status, 201);
    };
    await handover();
    assert.equal((await review(renter, bookingId, { subject: 'equipment', rating: 5 })).body.error.code, 'BOOKING_NOT_COMPLETED', 'not while active');
    await handover();
    const ledger = (await owner.agent.get(`/api/bookings/${bookingId}/payments`)).body.payments;
    const pay = (recordId, body) => post(owner, `/api/payments/${recordId}/actions`, { method: 'cash', mode: 'manual', ...body });
    await pay(ledger.rentalFee.id, { action: 'mark_paid', amount: '1000.00' });
    await pay(ledger.deposit.id, { action: 'mark_held', amount: '2000.00' });
    assert.equal((await inspect(owner, bookingId)).status, 201);
    await post(owner, `/api/payments/${ledger.deposit.id}/actions`, { action: 'release_deposit' });
    await post(owner, `/api/payments/${ledger.deposit.id}/actions`, { action: 'complete_refund', outcome: 'succeeded', method: 'cash' });
    assert.equal((await renter.agent.get(`/api/bookings/${bookingId}`)).body.booking.status, 'completed');

    const before = (await renter.agent.get(`/api/bookings/${bookingId}/reviews`)).body.reviews;
    assert.deepEqual(before.eligibility.equipment, { canReview: true, code: null, reason: null });
    assert.deepEqual(before.reviews, []);

    const equipment = await review(renter, bookingId, { subject: 'equipment', rating: 4, comment: '  Worked well, one battery was weak.  ' });
    assert.equal(equipment.status, 201, JSON.stringify(equipment.body));
    assert.deepEqual([equipment.body.review.subject, equipment.body.review.rating, equipment.body.review.comment, equipment.body.review.status],
      ['equipment', 4, 'Worked well, one battery was weak.', 'published']);
    assert.equal(equipment.body.review.reviewer.publicName, 'Sita R.');
    const ownerReview = await review(renter, bookingId, { subject: 'owner', rating: 5 });
    assert.equal(ownerReview.status, 201);
    assert.equal(ownerReview.body.review.comment, null);

    // Public listing page data, computed from the stored reviews.
    const pub = (await listingReviews(listingId)).body.reviews;
    assert.deepEqual(pub.equipmentRating, { average: '4.0', count: 1, distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 0 } });
    assert.deepEqual([pub.ownerRating.average, pub.ownerRating.count], ['5.0', 1]);
    assert.equal(pub.items.length, 2);
    assert.ok(!JSON.stringify(pub).includes(renter.user.email) && !JSON.stringify(pub).includes('Kumari'), 'no email or full name');
    const details = (await request(app).get(`/api/equipment/${listingId}`)).body.listing;
    assert.deepEqual(details.rating, { average: '4.0', count: 1 });
    assert.deepEqual(details.owner.rating, { average: '5.0', count: 1 });
    const profile = (await otherRenter.agent.get(`/api/users/${owner.user.id}`)).body;
    assert.deepEqual((profile.user ?? profile.profile ?? profile).ownerRating, { average: '5.0', count: 1 });
  });

  test('averages and counts come only from stored, published reviews; no reviews means no average', async () => {
    const listingId = await newListing(otherOwner.user.id);
    const empty = (await listingReviews(listingId)).body.reviews;
    assert.deepEqual([empty.equipmentRating.average, empty.equipmentRating.count, empty.items.length], [null, 0, 0]);
    assert.deepEqual((await request(app).get(`/api/equipment/${listingId}`)).body.listing.rating, { average: null, count: 0 });

    for (const rating of [5, 4, 2]) {
      const { bookingId } = await insertBooking({ listingId });
      assert.equal((await review(renter, bookingId, { subject: 'equipment', rating })).status, 201);
    }
    const summary = (await listingReviews(listingId)).body.reviews.equipmentRating;
    assert.deepEqual([summary.average, summary.count], ['3.7', 3]);
    const [[db]] = await pool.query("SELECT ROUND(AVG(rating), 1) AS avg, COUNT(*) AS n FROM reviews WHERE equipment_id = ? AND subject = 'equipment'", [listingId]);
    assert.deepEqual([summary.average, summary.count], [db.avg, Number(db.n)]);

    const search = await request(app).get('/api/equipment').query({ q: (await pool.query('SELECT title FROM equipment WHERE id = ?', [listingId]))[0][0].title.split(' ').slice(-1)[0] });
    const item = search.body.items.find((i) => i.id === listingId);
    assert.deepEqual(item.rating, { average: '3.7', count: 3 });
  });
});

describe('eligibility', () => {
  test('bookings that are not completed cannot be reviewed', async () => {
    for (const status of ['pending', 'approved', 'active', 'returned', 'rejected', 'cancelled', 'expired']) {
      const { bookingId } = await insertBooking({ status });
      const res = await review(renter, bookingId, { subject: 'equipment', rating: 5 });
      assert.equal(res.status, 409, status);
      assert.equal(res.body.error.code, 'BOOKING_NOT_COMPLETED', status);
      const view = (await renter.agent.get(`/api/bookings/${bookingId}/reviews`)).body.reviews;
      assert.equal(view.eligibility.equipment.canReview, false);
    }
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM reviews r JOIN bookings b ON b.id = r.booking_id WHERE b.renter_id = ? AND b.status <> ?', [renter.user.id, 'completed']);
    assert.equal(Number(n), 0);
  });

  test('the review window closes REVIEW_WINDOW_DAYS after completion', async () => {
    const { bookingId } = await insertBooking({ completedDaysAgo: 91 });
    const res = await review(renter, bookingId, { subject: 'owner', rating: 3 });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'REVIEW_WINDOW_CLOSED');
  });

  test('duplicate reviews are rejected, also when sent at the same moment', async () => {
    const { bookingId } = await insertBooking();
    assert.equal((await review(renter, bookingId, { subject: 'equipment', rating: 4 })).status, 201);
    const again = await review(renter, bookingId, { subject: 'equipment', rating: 1, comment: 'Changed my mind.' });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'REVIEW_EXISTS');
    // The other type is still allowed once; two at once give one review.
    const results = await Promise.all([review(renter, bookingId, { subject: 'owner', rating: 5 }), review(renter, bookingId, { subject: 'owner', rating: 2 })]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const [rows] = await pool.query('SELECT subject, rating FROM reviews WHERE booking_id = ? ORDER BY subject', [bookingId]);
    assert.equal(rows.length, 2);
    assert.equal(rows.find((r) => r.subject === 'equipment').rating, 4, 'the first review is unchanged');
  });
});

describe('ownership and integrity', () => {
  test('only the booking renter can review; owners cannot review their own listing', async () => {
    const { bookingId } = await insertBooking();
    assert.equal((await review(otherRenter, bookingId, { subject: 'equipment', rating: 5 })).status, 404);
    assert.equal((await review(otherOwner, bookingId, { subject: 'equipment', rating: 5 })).status, 404);
    const own = await review(owner, bookingId, { subject: 'owner', rating: 5 });
    assert.equal(own.status, 403);
    assert.equal(own.body.error.code, 'OWN_LISTING');
    assert.equal((await review(admin, bookingId, { subject: 'equipment', rating: 5 })).body.error.code, 'REVIEW_RENTER_ONLY');
    assert.equal((await request(app).post(`/api/bookings/${bookingId}/reviews`).send({ subject: 'equipment', rating: 5 })).status, 401);
    assert.equal((await otherRenter.agent.get(`/api/bookings/${bookingId}/reviews`)).status, 404);

    // Even a booking where the owner is the renter (impossible through the API) cannot be self-reviewed.
    const selfListing = await newListing(owner.user.id);
    const { bookingId: selfBooking } = await insertBooking({ listingId: selfListing, renterId: owner.user.id });
    assert.equal((await review(owner, selfBooking, { subject: 'owner', rating: 5 })).body.error.code, 'OWN_LISTING');
    await assert.rejects(pool.query(
      `INSERT INTO reviews (booking_id, equipment_id, owner_id, reviewer_id, subject, rating, created_at)
       VALUES (?, ?, ?, ?, 'owner', 5, UTC_TIMESTAMP(3))`, [selfBooking, selfListing, owner.user.id, owner.user.id],
    ), /chk_reviews_not_self/);
  });

  test('reviews cannot be edited or deleted, and the client cannot choose the reviewer, booking or status', async () => {
    const { bookingId } = await insertBooking();
    const created = (await review(renter, bookingId, { subject: 'equipment', rating: 3, comment: 'Average.' })).body.review;
    for (const extra of [{ reviewerId: otherRenter.user.id }, { bookingId: 1 }, { status: 'hidden' }, { equipmentId: 1 }, { createdAt: '2020-01-01' }]) {
      assert.equal((await review(renter, bookingId, { subject: 'owner', rating: 5, ...extra })).status, 400, JSON.stringify(extra));
    }
    for (const method of ['put', 'patch', 'delete']) {
      assert.equal((await renter.agent[method](`/api/bookings/${bookingId}/reviews/${created.id}`).set('X-CSRF-Token', renter.csrf).send({ rating: 5 })).status, 404, method);
    }
    // Moderation is for administrators only.
    for (const actor of [renter, owner]) {
      assert.equal((await moderate(actor, created.id, { action: 'hide', reason: 'I do not like it.' })).status, 403);
    }
    const [[row]] = await pool.query('SELECT rating, comment, status FROM reviews WHERE id = ?', [created.id]);
    assert.deepEqual([row.rating, row.comment, row.status], [3, 'Average.', 'published']);
  });

  test('ratings outside 1-5, or not whole numbers, are rejected', async () => {
    const { bookingId } = await insertBooking();
    for (const rating of [0, 6, -1, 3.5, '4', null, 'five', true, 100]) {
      const res = await review(renter, bookingId, { subject: 'equipment', rating });
      assert.equal(res.status, 400, JSON.stringify(rating));
      assert.equal(res.body.error.details[0].field, 'rating');
    }
    assert.equal((await review(renter, bookingId, { subject: 'equipment' })).status, 400);
    assert.equal((await review(renter, bookingId, { subject: 'listing', rating: 5 })).status, 400);
    assert.equal((await review(renter, bookingId, { subject: 'equipment', rating: 5, comment: 'x'.repeat(2001) })).status, 400);
    await assert.rejects(pool.query(
      `INSERT INTO reviews (booking_id, equipment_id, owner_id, reviewer_id, subject, rating, created_at)
       SELECT b.id, b.equipment_id, e.owner_id, b.renter_id, 'equipment', 9, UTC_TIMESTAMP(3) FROM bookings b JOIN equipment e ON e.id = b.equipment_id WHERE b.id = ?`, [bookingId],
    ), /chk_reviews_rating/, 'the database refuses it too');
    assert.equal((await pool.query('SELECT COUNT(*) AS n FROM reviews WHERE booking_id = ?', [bookingId]))[0][0].n, 0);
  });

  test('a review does not change the booking, its history or its payment records', async () => {
    const { bookingId } = await insertBooking();
    await owner.agent.get(`/api/bookings/${bookingId}/payments`); // creates the payment records
    const snapshot = async () => ({
      booking: (await pool.query('SELECT status, rental_amount, deposit_amount, updated_at FROM bookings WHERE id = ?', [bookingId]))[0],
      history: (await pool.query('SELECT id, to_status FROM booking_status_history WHERE booking_id = ? ORDER BY id', [bookingId]))[0],
      payments: (await pool.query('SELECT id, status, amount, updated_at FROM payment_records WHERE booking_id = ? ORDER BY id', [bookingId]))[0],
      paymentEvents: (await pool.query('SELECT COUNT(*) AS n FROM payment_events e JOIN payment_records r ON r.id = e.payment_record_id WHERE r.booking_id = ?', [bookingId]))[0],
    });
    const before = await snapshot();
    assert.equal((await review(renter, bookingId, { subject: 'equipment', rating: 1, comment: 'Broken on arrival.' })).status, 201);
    assert.equal((await review(renter, bookingId, { subject: 'owner', rating: 1 })).status, 201);
    assert.deepEqual(await snapshot(), before);
  });
});

describe('moderation', () => {
  test('administrators hide and restore reviews with a reason; content is kept, averages and lists follow, and it is audited', async () => {
    const listingId = await newListing();
    const keep = await insertBooking({ listingId });
    const abusive = await insertBooking({ listingId, renterId: otherRenter.user.id });
    await review(renter, keep.bookingId, { subject: 'equipment', rating: 5, comment: 'Great drill.' });
    const bad = (await review(otherRenter, abusive.bookingId, { subject: 'equipment', rating: 1, comment: 'Personal insult and a phone number.' })).body.review;

    assert.equal((await moderate(admin, bad.id, { action: 'hide' })).status, 400, 'reason required');
    const hidden = await moderate(admin, bad.id, { action: 'hide', reason: 'Contains personal abuse and contact details.' });
    assert.equal(hidden.status, 200, JSON.stringify(hidden.body));
    assert.equal(hidden.body.review.status, 'hidden');
    assert.equal(hidden.body.review.comment, 'Personal insult and a phone number.', 'content kept for the record');
    assert.equal((await moderate(admin, bad.id, { action: 'hide', reason: 'Again.' })).body.error.code, 'REVIEW_ALREADY_IN_STATE');

    const pub = (await listingReviews(listingId)).body.reviews;
    assert.deepEqual([pub.equipmentRating.average, pub.equipmentRating.count, pub.items.length, pub.hiddenCount], ['5.0', 1, 1, 1]);
    assert.ok(!JSON.stringify(pub).includes('Personal insult'));

    // The author sees that and why it was hidden.
    const authorView = (await otherRenter.agent.get(`/api/bookings/${abusive.bookingId}/reviews`)).body.reviews.reviews[0];
    assert.deepEqual([authorView.status, authorView.moderation.reason], ['hidden', 'Contains personal abuse and contact details.']);

    const restored = await moderate(admin, bad.id, { action: 'restore', reason: 'Author appealed; contact details were a shop number.' });
    assert.equal(restored.body.review.status, 'published');
    assert.deepEqual(restored.body.review.moderationHistory.map((e) => [e.action, e.fromStatus, e.toStatus]), [['hide', 'published', 'hidden'], ['restore', 'hidden', 'published']]);
    assert.equal((await listingReviews(listingId)).body.reviews.equipmentRating.average, '3.0');

    const [logs] = await pool.query("SELECT action, reason FROM admin_audit_logs WHERE target_type = 'review' AND target_id = ? ORDER BY id", [bad.id]);
    assert.deepEqual(logs.map((l) => l.action), ['review.hide', 'review.restore']);
    const queue = (await admin.agent.get('/api/admin/reviews').query({ status: 'published' })).body;
    assert.ok(queue.items.some((item) => item.id === bad.id && item.reviewer.fullName));
    assert.equal((await renter.agent.get('/api/admin/reviews')).status, 403);
  });
});
