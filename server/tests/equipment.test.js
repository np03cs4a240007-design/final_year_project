// Module 2 tests: listing creation, ownership, validation, photos, status and visibility.
// Needs MySQL with migrations applied. Accounts use the reserved @equipment-test.invalid
// domain; their listings, bookings, audit rows and photo files are removed afterwards.
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { pool } from '../src/db/pool.js';
import { createAccount } from '../src/services/auth.service.js';
import { assertBookable } from '../src/services/equipment.service.js';

const TEST_DOMAIN = 'equipment-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 100, registerLimit: 100, passwordLimit: 100 } });

// A valid 1x1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter += 1)}`;

async function signUp(role) {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/register')
    .send({ fullName: `Test ${role}`, email: `${role}.${unique()}@${TEST_DOMAIN}`, password: PASSWORD, role });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user };
}

async function signInAdmin() {
  const email = `admin.${unique()}@${TEST_DOMAIN}`;
  await createAccount({ fullName: 'Test Admin', email, password: PASSWORD, role: 'admin' });
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: PASSWORD });
  return { agent, csrf: res.body.csrfToken, user: res.body.user };
}

let categoryId;
let ownerA;
let ownerB;
let renter;
let admin;

function validListing(overrides = {}) {
  return {
    title: `Test drill ${unique()}`,
    description: 'Corded impact drill with case and a basic set of bits.',
    categoryId,
    condition: 'good',
    rentalRate: '450',
    depositAmount: '3000',
    minRentalDays: 1,
    maxRentalDays: 14,
    locationCity: 'Lalitpur',
    locationArea: 'Jawalakhel',
    pickupInstructions: 'Ring the bell at the blue gate.',
    specifications: [{ name: 'Power', value: '600 W' }],
    ...overrides,
  };
}

async function createAs(owner, overrides) {
  const res = await owner.agent.post('/api/equipment').set('X-CSRF-Token', owner.csrf).send(validListing(overrides));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.listing;
}

function uploadPng(owner, listingId, name = 'photo.png') {
  return owner.agent
    .post(`/api/equipment/${listingId}/images`)
    .set('X-CSRF-Token', owner.csrf)
    .attach('photos', PNG, { filename: name, contentType: 'image/png' });
}

function setStatus(actor, listingId, status, reason) {
  return actor.agent
    .patch(`/api/equipment/${listingId}/status`)
    .set('X-CSRF-Token', actor.csrf)
    .send(reason ? { status, reason } : { status });
}

async function publishedListing(owner, overrides) {
  const listing = await createAs(owner, overrides);
  assert.equal((await uploadPng(owner, listing.id)).status, 201);
  assert.equal((await setStatus(owner, listing.id, 'active')).status, 200);
  return listing;
}

before(async () => {
  const [rows] = await pool.query("SELECT id FROM categories WHERE slug = 'power-tools'");
  categoryId = rows[0].id;
  [ownerA, ownerB, renter, admin] = await Promise.all([signUp('owner'), signUp('owner'), signUp('renter'), signInAdmin()]);
});

after(async () => {
  const like = `%@${TEST_DOMAIN}`;
  const [listings] = await pool.query('SELECT e.id FROM equipment e JOIN users u ON u.id = e.owner_id WHERE u.email LIKE ?', [like]);
  const ids = listings.map((row) => row.id);
  if (ids.length > 0) {
    await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [ids]);
    await pool.query('DELETE FROM equipment WHERE id IN (?)', [ids]);
    await Promise.all(ids.map((id) => rm(path.join(env.uploadDir, 'equipment', String(id)), { recursive: true, force: true })));
  }
  await pool.query('DELETE l FROM admin_audit_logs l JOIN users u ON u.id = l.admin_id WHERE u.email LIKE ?', [like]);
  await pool.query('DELETE FROM users WHERE email LIKE ?', [like]);
  await pool.end();
});

describe('creating listings', () => {
  test('an owner creates a draft listing owned by them', async () => {
    const res = await ownerA.agent.post('/api/equipment').set('X-CSRF-Token', ownerA.csrf).send(validListing({ rentalRate: 450 }));
    assert.equal(res.status, 201);
    const { listing } = res.body;
    assert.equal(listing.status, 'draft');
    assert.equal(listing.owner.id, ownerA.user.id);
    assert.equal(listing.rentalRate, '450.00', 'money is normalised to two decimals');
    assert.equal(listing.pricingUnit, 'day');
    assert.equal(listing.depositAmount, '3000.00');
    assert.equal(listing.category.slug, 'power-tools');
    assert.deepEqual(listing.specifications, [{ name: 'Power', value: '600 W' }]);
    assert.equal(listing.bookable.allowed, false, 'drafts cannot be booked');
  });

  test('an ownerId (or status) sent by the browser is rejected, not trusted', async () => {
    for (const extra of [{ ownerId: ownerB.user.id }, { status: 'active' }, { isDemoData: true }]) {
      const res = await ownerA.agent.post('/api/equipment').set('X-CSRF-Token', ownerA.csrf).send(validListing(extra));
      assert.equal(res.status, 400, JSON.stringify(extra));
      assert.equal(res.body.error.details[0].message, 'This field cannot be set.');
    }
  });

  test('renters and anonymous visitors cannot create listings', async () => {
    const asRenter = await renter.agent.post('/api/equipment').set('X-CSRF-Token', renter.csrf).send(validListing());
    assert.equal(asRenter.status, 403);
    const anonymous = await request(app).post('/api/equipment').send(validListing());
    assert.equal(anonymous.status, 401);
  });

  test('invalid prices and deposits are rejected with field errors', async () => {
    const cases = [
      [{ rentalRate: '0' }, 'rentalRate'],
      [{ rentalRate: '-50' }, 'rentalRate'],
      [{ rentalRate: 'abc' }, 'rentalRate'],
      [{ rentalRate: '12.345' }, 'rentalRate'],
      [{ rentalRate: '2000000' }, 'rentalRate'],
      [{ depositAmount: '-1' }, 'depositAmount'],
      [{ pricingUnit: 'hour' }, 'pricingUnit'],
      [{ minRentalDays: 5, maxRentalDays: 2 }, 'maxRentalDays'],
      [{ title: 'Hi' }, 'title'],
    ];
    for (const [override, field] of cases) {
      const res = await ownerA.agent.post('/api/equipment').set('X-CSRF-Token', ownerA.csrf).send(validListing(override));
      assert.equal(res.status, 400, JSON.stringify(override));
      assert.ok(res.body.error.details.some((d) => d.field === field), `${JSON.stringify(override)} -> ${JSON.stringify(res.body.error.details)}`);
    }
  });

  test('an unknown category is rejected', async () => {
    const res = await ownerA.agent.post('/api/equipment').set('X-CSRF-Token', ownerA.csrf).send(validListing({ categoryId: 999999 }));
    assert.equal(res.status, 400);
    assert.equal(res.body.error.details[0].field, 'categoryId');
  });
});

describe('editing and ownership', () => {
  test('an owner edits their own listing', async () => {
    const listing = await createAs(ownerA);
    const res = await ownerA.agent
      .patch(`/api/equipment/${listing.id}`)
      .set('X-CSRF-Token', ownerA.csrf)
      .send({ rentalRate: '500.5', title: 'Bosch impact drill (updated)', specifications: [{ name: 'Weight', value: '1.8 kg' }] });
    assert.equal(res.status, 200);
    assert.equal(res.body.listing.rentalRate, '500.50');
    assert.equal(res.body.listing.title, 'Bosch impact drill (updated)');
    assert.deepEqual(res.body.listing.specifications, [{ name: 'Weight', value: '1.8 kg' }]);
    assert.equal(res.body.listing.description, listing.description, 'unchanged fields are kept');
  });

  test('edits are validated against stored values (max days below stored min)', async () => {
    const listing = await createAs(ownerA, { minRentalDays: 3, maxRentalDays: 10 });
    const res = await ownerA.agent.patch(`/api/equipment/${listing.id}`).set('X-CSRF-Token', ownerA.csrf).send({ maxRentalDays: 2 });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.details[0].field, 'maxRentalDays');
  });

  test("another owner cannot edit, change the status of, or add photos to someone else's listing", async () => {
    const listing = await createAs(ownerA);
    const edit = await ownerB.agent.patch(`/api/equipment/${listing.id}`).set('X-CSRF-Token', ownerB.csrf).send({ title: 'Hijacked listing' });
    assert.equal(edit.status, 403);
    assert.equal(edit.body.error.code, 'NOT_LISTING_OWNER');
    assert.equal((await setStatus(ownerB, listing.id, 'inactive')).status, 403);
    assert.equal((await uploadPng(ownerB, listing.id)).status, 403);

    const [rows] = await pool.query('SELECT title, status FROM equipment WHERE id = ?', [listing.id]);
    assert.equal(rows[0].title, listing.title);
    assert.equal(rows[0].status, 'draft');
  });

  test('an administrator can intervene, and the change is audit-logged', async () => {
    const listing = await publishedListing(ownerA);
    const noReason = await setStatus(admin, listing.id, 'suspended');
    assert.equal(noReason.status, 400);
    assert.equal(noReason.body.error.details[0].field, 'reason');

    const res = await setStatus(admin, listing.id, 'suspended', 'Misleading description reported by renters.');
    assert.equal(res.status, 200);
    assert.equal(res.body.listing.status, 'suspended');

    const [logs] = await pool.query(
      "SELECT action, reason, details FROM admin_audit_logs WHERE target_type = 'equipment' AND target_id = ?",
      [listing.id],
    );
    assert.equal(logs.length, 1);
    assert.equal(logs[0].action, 'equipment.status_change');
    assert.deepEqual(logs[0].details, { from: 'active', to: 'suspended' });

    const ownerTries = await setStatus(ownerA, listing.id, 'active');
    assert.equal(ownerTries.status, 409);
    assert.equal(ownerTries.body.error.code, 'LISTING_SUSPENDED');
  });

  test('owners cannot suspend listings', async () => {
    const listing = await createAs(ownerA);
    const res = await setStatus(ownerA, listing.id, 'suspended');
    assert.equal(res.status, 403);
  });
});

describe('photos', () => {
  test('a valid PNG is stored and served', async () => {
    const listing = await createAs(ownerA);
    const res = await uploadPng(ownerA, listing.id);
    assert.equal(res.status, 201);
    assert.equal(res.body.images.length, 1);
    assert.equal(res.body.images[0].mimeType, 'image/png');
    assert.match(res.body.images[0].url, new RegExp(`^/uploads/equipment/${listing.id}/[0-9a-f]{32}\\.png$`));

    const file = await request(app).get(res.body.images[0].url);
    assert.equal(file.status, 200);
    assert.equal(file.headers['content-type'], 'image/png');
  });

  test('a non-image disguised as a JPEG is rejected', async () => {
    const listing = await createAs(ownerA);
    const res = await ownerA.agent
      .post(`/api/equipment/${listing.id}/images`)
      .set('X-CSRF-Token', ownerA.csrf)
      .attach('photos', Buffer.from('<script>alert(1)</script> not really an image'), { filename: 'photo.jpg', contentType: 'image/jpeg' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'UNSUPPORTED_FILE_TYPE');
    const [rows] = await pool.query('SELECT COUNT(*) AS total FROM equipment_images WHERE equipment_id = ?', [listing.id]);
    assert.equal(Number(rows[0].total), 0);
  });

  test('a mixed batch is rejected as a whole', async () => {
    const listing = await createAs(ownerA);
    const res = await ownerA.agent
      .post(`/api/equipment/${listing.id}/images`)
      .set('X-CSRF-Token', ownerA.csrf)
      .attach('photos', PNG, { filename: 'good.png', contentType: 'image/png' })
      .attach('photos', Buffer.from('GIF89a........'), { filename: 'animated.gif', contentType: 'image/gif' });
    assert.equal(res.status, 400);
    const [rows] = await pool.query('SELECT COUNT(*) AS total FROM equipment_images WHERE equipment_id = ?', [listing.id]);
    assert.equal(Number(rows[0].total), 0);
  });

  test('files over 5 MB are rejected', async () => {
    const listing = await createAs(ownerA);
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    const res = await ownerA.agent
      .post(`/api/equipment/${listing.id}/images`)
      .set('X-CSRF-Token', ownerA.csrf)
      .attach('photos', big, { filename: 'huge.png', contentType: 'image/png' });
    assert.equal(res.status, 413);
    assert.equal(res.body.error.code, 'FILE_TOO_LARGE');
  });

  test('a published listing keeps at least one photo', async () => {
    const listing = await publishedListing(ownerA);
    const details = await ownerA.agent.get(`/api/equipment/${listing.id}`);
    const imageId = details.body.listing.images[0].id;
    const res = await ownerA.agent.delete(`/api/equipment/${listing.id}/images/${imageId}`).set('X-CSRF-Token', ownerA.csrf);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'LAST_PHOTO');
  });
});

describe('status, visibility and bookability', () => {
  test('publishing requires a photo', async () => {
    const listing = await createAs(ownerA);
    const res = await setStatus(ownerA, listing.id, 'active');
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'LISTING_INCOMPLETE');
  });

  test('active listings are public; inactive ones disappear from search and public details', async () => {
    const token = `zq${unique()}`;
    const listing = await publishedListing(ownerA, { title: `Rotary hammer ${token}` });

    const found = await request(app).get('/api/equipment').query({ q: token });
    assert.equal(found.status, 200);
    assert.deepEqual(found.body.items.map((item) => item.id), [listing.id]);

    const publicDetails = await request(app).get(`/api/equipment/${listing.id}`);
    assert.equal(publicDetails.status, 200);
    assert.equal(publicDetails.body.listing.pickupInstructions, undefined, 'pickup instructions are not public');
    assert.equal(publicDetails.body.listing.status, undefined);
    assert.equal(publicDetails.body.listing.owner.email, undefined);

    assert.equal((await setStatus(ownerA, listing.id, 'inactive')).status, 200);

    const afterDeactivation = await request(app).get('/api/equipment').query({ q: token });
    assert.equal(afterDeactivation.body.total, 0);
    assert.equal((await request(app).get(`/api/equipment/${listing.id}`)).status, 404);
    assert.equal((await renter.agent.get(`/api/equipment/${listing.id}`)).status, 404);

    const ownerView = await ownerA.agent.get(`/api/equipment/${listing.id}`);
    assert.equal(ownerView.status, 200, 'the owner still sees their inactive listing');
    assert.equal(ownerView.body.listing.status, 'inactive');
  });

  test('draft listings are not public', async () => {
    const token = `zq${unique()}`;
    const listing = await createAs(ownerA, { title: `Draft saw ${token}` });
    assert.equal((await request(app).get('/api/equipment').query({ q: token })).body.total, 0);
    assert.equal((await request(app).get(`/api/equipment/${listing.id}`)).status, 404);
  });

  test('deactivating keeps existing bookings and reports how many are open', async () => {
    const listing = await publishedListing(ownerA);
    await pool.query(
      `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                             daily_rate, rental_amount, deposit_amount, status)
       VALUES (?, ?, ?, '2030-01-01 03:15:00', '2030-01-03 03:15:00', 2, 450.00, 900.00, 3000.00, 'approved')`,
      [`T${unique()}`.slice(0, 10), listing.id, renter.user.id],
    );

    const res = await setStatus(ownerA, listing.id, 'inactive');
    assert.equal(res.status, 200);
    assert.equal(res.body.openBookingCount, 1);

    const [bookings] = await pool.query('SELECT status FROM bookings WHERE equipment_id = ?', [listing.id]);
    assert.deepEqual(bookings.map((b) => b.status), ['approved'], 'the booking is untouched');
  });

  test('only active listings are bookable', async () => {
    const draft = await createAs(ownerA);
    await assert.rejects(assertBookable(draft.id), (error) => error.code === 'LISTING_NOT_BOOKABLE');

    const active = await publishedListing(ownerA);
    await assertBookable(active.id);

    await setStatus(ownerA, active.id, 'inactive');
    await assert.rejects(assertBookable(active.id), (error) => error.code === 'LISTING_NOT_BOOKABLE');
  });

  test('search validates filters and paginates', async () => {
    const bad = await request(app).get('/api/equipment').query({ from: '2030-02-10', to: '2030-02-01' });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.details[0].field, 'to');

    const page = await request(app).get('/api/equipment').query({ pageSize: 2, sort: 'price_asc' });
    assert.equal(page.status, 200);
    assert.ok(page.body.items.length <= 2);
    assert.equal(page.body.pageSize, 2);
  });

  test('date filters flag listings that are booked on those dates', async () => {
    const token = `zq${unique()}`;
    const listing = await publishedListing(ownerA, { title: `Tile cutter ${token}` });
    await pool.query(
      // Nepal midnight 10 March to Nepal midnight 13 March 2030, as UTC.
      `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                             daily_rate, rental_amount, deposit_amount, status)
       VALUES (?, ?, ?, '2030-03-09 18:15:00', '2030-03-12 18:15:00', 3, 450.00, 1350.00, 3000.00, 'approved')`,
      [`T${unique()}`.slice(0, 10), listing.id, renter.user.id],
    );

    const clash = await request(app).get('/api/equipment').query({ q: token, from: '2030-03-11', to: '2030-03-13' });
    assert.equal(clash.body.items[0].availability.status, 'unavailable');
    const free = await request(app).get('/api/equipment').query({ q: token, from: '2030-03-20', to: '2030-03-21' });
    assert.equal(free.body.items[0].availability.status, 'available');
  });
});

describe('owner workspace', () => {
  test("an owner sees only their own listings with status counts", async () => {
    const owner = await signUp('owner');
    await createAs(owner);
    await publishedListing(owner);
    await createAs(ownerB);

    const res = await owner.agent.get('/api/owner/equipment');
    assert.equal(res.status, 200);
    assert.equal(res.body.items.length, 2);
    assert.deepEqual(res.body.counts, { draft: 1, active: 1, inactive: 0, suspended: 0, total: 2 });

    const drafts = await owner.agent.get('/api/owner/equipment').query({ status: 'draft' });
    assert.equal(drafts.body.items.length, 1);
    assert.equal(drafts.body.items[0].imageCount, 0);

    assert.equal((await renter.agent.get('/api/owner/equipment')).status, 403);
  });

  test('categories are listed publicly', async () => {
    const res = await request(app).get('/api/categories');
    assert.equal(res.status, 200);
    assert.ok(res.body.categories.some((c) => c.slug === 'photography-gear'));
  });
});
