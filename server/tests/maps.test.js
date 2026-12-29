// Map and nearby search: pickup points (validation, privacy), distance search, the map
// endpoint, the agreed pickup point on bookings, and place search (with a stubbed provider,
// so tests never call the real geocoding service).
// Fixture titles contain a unique token (T) and every search includes it.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { configureGeocoderForTests } from '../src/services/geocode.service.js';
import { todayInNepal } from '../src/utils/dates.js';

const TEST_DOMAIN = 'maps-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, placeSearchLimit: 10000, loginLimit: 100, registerLimit: 100 } });
const T = `mp${Date.now().toString(36)}`;
let counter = 0;
const unique = () => `${T}${(counter += 1)}`;

// The searcher's point for the fixtures, and the listings around it.
const ORIGIN = { lat: 27.7, lng: 85.3 };
const listings = {};
let owner;
let renter;
let otherRenter;
let categoryId;

function daysFromToday(days) {
  const [year, month, day] = todayInNepal().split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
const at = (days, time = '09:00') => `${daysFromToday(days)}T${time}:00+05:45`;

// Great-circle distance in km (the same sphere radius MySQL's ST_Distance_Sphere uses).
function distanceKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2
    + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6370.986 * Math.asin(Math.sqrt(h));
}

async function signUp(role) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register')
    .send({ fullName: `Map ${role}`, email: `${role}.${unique()}@${TEST_DOMAIN}`, password: PASSWORD, role });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user };
}

async function insertListing(key, { point = null, address = null, status = 'active', rate = '500.00' } = {}) {
  const [result] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, location_area, pickup_latitude, pickup_longitude, pickup_address, status)
     VALUES (?, ?, ?, 'Equipment used by the map tests.', 'good', ?, '1000.00', 1, 14, 'Lalitpur', 'Jawalakhel', ?, ?, ?, ?)`,
    [owner.user.id, categoryId, `${T} ${key}`, rate, point?.[0] ?? null, point?.[1] ?? null, address, status],
  );
  listings[key] = result.insertId;
  return result.insertId;
}

const search = (query) => request(app).get('/api/equipment').query({ q: T, ...query });
const mapSearch = (query) => request(app).get('/api/equipment/map').query({ q: T, ...query });
const keys = (res) => res.body.items.map((item) => item.title.replace(`${T} `, ''));

before(async () => {
  owner = await signUp('owner');
  renter = await signUp('renter');
  otherRenter = await signUp('renter');
  const [[category]] = await pool.query("SELECT id FROM categories WHERE slug = 'power-tools'");
  categoryId = category.id;

  await insertListing('near', { point: [27.7034, 85.3071], address: 'House 12, Secret Lane, Jawalakhel' }); // ~0.8 km
  await insertListing('mid', { point: [27.7391, 85.3012], rate: '1500.00' }); // ~4.4 km
  await insertListing('far', { point: [27.8996, 85.3004] }); // ~22 km
  await insertListing('nopoint');
  await insertListing('hidden', { point: [27.7011, 85.3012], status: 'inactive' });
});

after(async () => {
  const ids = Object.values(listings);
  try {
    if (ids.length === 0) return;
    await pool.query('DELETE FROM payment_events WHERE payment_record_id IN (SELECT r.id FROM payment_records r JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?))', [ids]);
    await pool.query('DELETE r FROM payment_records r JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)', [ids]);
    await pool.query('DELETE h FROM booking_status_history h JOIN bookings b ON b.id = h.booking_id WHERE b.equipment_id IN (?)', [ids]);
    await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [ids]);
    await pool.query('DELETE FROM equipment_blocked_dates WHERE equipment_id IN (?)', [ids]);
    await pool.query('DELETE FROM equipment WHERE id IN (?)', [ids]);
  } finally {
    await pool.query('DELETE FROM users WHERE email LIKE ?', [`%@${TEST_DOMAIN}`]);
    await pool.end();
  }
});

describe('pickup points on listings', () => {
  const base = () => ({
    title: `${T} created with a point`, description: 'A listing created through the API with a pickup point.',
    categoryId, condition: 'good', rentalRate: '700', depositAmount: '2000', locationCity: 'Lalitpur', locationArea: 'Pulchowk',
  });
  const create = (body) => owner.agent.post('/api/equipment').set('X-CSRF-Token', owner.csrf).send(body);

  test('the owner saves an exact point and address; the public sees only the approximate point', async () => {
    const res = await create({ ...base(), pickupLocation: { latitude: '27.678123', longitude: 85.316789 }, pickupAddress: 'Flat 3, Pulchowk Road' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    listings.created = res.body.listing.id;
    assert.deepEqual(res.body.listing.pickup, { point: { latitude: 27.678123, longitude: 85.316789 }, address: 'Flat 3, Pulchowk Road' });
    // The approximate point is the centre of the 0.01-degree cell, derived by the database.
    assert.deepEqual(res.body.listing.approxLocation, { latitude: 27.675, longitude: 85.315, precisionKm: 0.8 });
    assert.ok(distanceKm(res.body.listing.approxLocation, { latitude: 27.678123, longitude: 85.316789 }) <= 0.8);

    await pool.query("UPDATE equipment SET status = 'active' WHERE id = ?", [listings.created]);
    const publicView = await request(app).get(`/api/equipment/${listings.created}`);
    assert.equal(publicView.status, 200);
    assert.equal(publicView.body.listing.pickup, undefined);
    assert.equal(publicView.body.listing.pickupInstructions, undefined);
    assert.ok(!JSON.stringify(publicView.body).includes('27.678123') && !JSON.stringify(publicView.body).includes('Pulchowk Road'));
    assert.deepEqual(publicView.body.listing.approxLocation, { latitude: 27.675, longitude: 85.315, precisionKm: 0.8 });
  });

  test('coordinates are validated: range, Nepal service area, both parts, numbers only, no extra fields', async () => {
    const cases = [
      [{ latitude: 95, longitude: 85.3 }, 'pickupLocation.latitude'],
      [{ latitude: 85.3, longitude: 27.7 }, 'pickupLocation.latitude'], // swapped: outside Nepal
      [{ latitude: 51.5, longitude: -0.12 }, 'pickupLocation.latitude'], // London
      [{ latitude: 27.7 }, 'pickupLocation.longitude'],
      [{ latitude: 'north', longitude: 85.3 }, 'pickupLocation.latitude'],
      [{ latitude: 27.7, longitude: 85.3, accuracy: 5 }, 'accuracy'],
    ];
    for (const [pickupLocation, field] of cases) {
      const res = await create({ ...base(), pickupLocation });
      assert.equal(res.status, 400, JSON.stringify(pickupLocation));
      assert.ok(res.body.error.details.some((detail) => detail.field === field), `${JSON.stringify(pickupLocation)} -> ${JSON.stringify(res.body.error.details)}`);
    }
    // Generated approximate columns cannot be written through the API.
    const res = await create({ ...base(), approxLatitude: 27.7 });
    assert.equal(res.status, 400);
  });

  test('a pickup point can be moved or removed (null clears both parts and the approximate point)', async () => {
    const patch = (body) => owner.agent.patch(`/api/equipment/${listings.created}`).set('X-CSRF-Token', owner.csrf).send(body);
    const moved = await patch({ pickupLocation: { latitude: 27.69, longitude: 85.32 } });
    assert.equal(moved.status, 200);
    assert.deepEqual(moved.body.listing.approxLocation, { latitude: 27.695, longitude: 85.325, precisionKm: 0.8 });
    const removed = await patch({ pickupLocation: null, pickupAddress: null });
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.body.listing.pickup, { point: null, address: null });
    assert.equal(removed.body.listing.approxLocation, null);
  });

  test('the database rejects half a point', async () => {
    await assert.rejects(
      pool.query('UPDATE equipment SET pickup_latitude = 27.7, pickup_longitude = NULL WHERE id = ?', [listings.nopoint]),
      (error) => error.code === 'ER_CHECK_CONSTRAINT_VIOLATED',
    );
  });
});

describe('nearby search', () => {
  test('returns listings within the radius, nearest first, with distances from the approximate point', async () => {
    const res = await search({ ...ORIGIN, radiusKm: 5 });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(keys(res), ['near', 'mid']);
    assert.equal(res.body.filters.sort, 'distance');
    assert.deepEqual(res.body.filters.near, { latitude: 27.7, longitude: 85.3, radiusKm: 5 });
    for (const item of res.body.items) {
      const expected = distanceKm({ latitude: 27.7, longitude: 85.3 }, item.approxLocation);
      assert.ok(Math.abs(item.distanceKm - expected) <= 0.06, `${item.distanceKm} vs ${expected}`);
    }
    // Nothing exact in the public results.
    assert.ok(!JSON.stringify(res.body).includes('27.7034') && !JSON.stringify(res.body).includes('Secret Lane'));
  });

  test('a wider radius reaches further; listings without a point and hidden listings never appear', async () => {
    const res = await search({ ...ORIGIN, radiusKm: 30 });
    assert.deepEqual(keys(res), ['near', 'mid', 'far']);
    const plain = await search({});
    assert.ok(keys(plain).includes('nopoint') && !keys(plain).includes('hidden'));
    assert.equal(plain.body.items.find((item) => item.title.endsWith('nopoint')).approxLocation, null);
    assert.equal(plain.body.items[0].distanceKm, null);
  });

  test('combines with price and availability filters', async () => {
    const cheap = await search({ ...ORIGIN, radiusKm: 30, maxRate: '1000' });
    assert.deepEqual(keys(cheap), ['near', 'far']);

    await pool.query(
      'INSERT INTO equipment_blocked_dates (equipment_id, start_date, end_date, reason, created_by) VALUES (?, ?, ?, ?, ?)',
      [listings.near, daysFromToday(10), daysFromToday(12), 'Servicing', owner.user.id],
    );
    const dates = { from: daysFromToday(11), to: daysFromToday(13) };
    const all = await search({ ...ORIGIN, radiusKm: 30, ...dates });
    assert.deepEqual(keys(all), ['mid', 'far', 'near']); // unavailable last, then by distance
    assert.equal(all.body.items.at(-1).availability.status, 'unavailable');
    const availableOnly = await search({ ...ORIGIN, radiusKm: 30, ...dates, available: 'true' });
    assert.deepEqual(keys(availableOnly), ['mid', 'far']);
  });

  test('invalid location queries are refused with field messages', async () => {
    const cases = [
      [{ lat: 27.7 }, 'lng'],
      [{ ...ORIGIN, radiusKm: 500 }, 'radiusKm'],
      [{ radiusKm: 5 }, 'radiusKm'],
      [{ sort: 'distance' }, 'sort'],
      [{ lat: 'x', lng: 85.3 }, 'lat'],
      [{ available: 'true' }, 'available'],
    ];
    for (const [query, field] of cases) {
      const res = await search(query);
      assert.equal(res.status, 400, JSON.stringify(query));
      assert.ok(res.body.error.details.some((detail) => detail.field === field), JSON.stringify(res.body.error.details));
    }
  });
});

describe('map endpoint', () => {
  test('returns markers only for listings with a point and counts the ones without', async () => {
    const res = await mapSearch({});
    assert.equal(res.status, 200);
    assert.deepEqual(new Set(keys(res)), new Set(['near', 'mid', 'far']));
    // 'nopoint', and the listing whose point was removed above.
    assert.equal(res.body.withoutLocation, 2);
    assert.equal(res.body.truncated, false);
    assert.ok(res.body.items.every((item) => item.approxLocation));

    const nearby = await mapSearch({ ...ORIGIN, radiusKm: 5 });
    assert.deepEqual(keys(nearby), ['near', 'mid']);
    assert.equal(nearby.body.withoutLocation, 2);
  });

  test('no results is an empty list, not an error', async () => {
    const res = await mapSearch({ lat: 29.3, lng: 81.2, radiusKm: 2 });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.items, []);
    assert.equal(res.body.total, 0);
  });
});

describe('agreed pickup point on bookings', () => {
  const detailsFor = (actor, id) => actor.agent.get(`/api/bookings/${id}`);

  test('exact details are shared only with the parties once the booking is confirmed, and stay as agreed', async () => {
    const created = await renter.agent.post('/api/bookings').set('X-CSRF-Token', renter.csrf)
      .send({ equipmentId: listings.near, startAt: at(20), endAt: at(22) });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const bookingId = created.body.booking.id;

    const pending = await detailsFor(renter, bookingId);
    assert.equal(pending.body.booking.pickup, null);
    assert.deepEqual(pending.body.booking.approxLocation, { latitude: 27.705, longitude: 85.305, precisionKm: 0.8 });
    assert.ok(!JSON.stringify(pending.body).includes('Secret Lane'));

    const approved = await owner.agent.post(`/api/bookings/${bookingId}/approve`).set('X-CSRF-Token', owner.csrf).send({});
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const confirmed = await detailsFor(renter, bookingId);
    assert.deepEqual(confirmed.body.booking.pickup, { point: { latitude: 27.7034, longitude: 85.3071 }, address: 'House 12, Secret Lane, Jawalakhel' });

    // The owner later moves the listing's point: the booking keeps what was agreed.
    await owner.agent.patch(`/api/equipment/${listings.near}`).set('X-CSRF-Token', owner.csrf)
      .send({ pickupLocation: { latitude: 27.71, longitude: 85.31 }, pickupAddress: 'New place' });
    const later = await detailsFor(renter, bookingId);
    assert.deepEqual(later.body.booking.pickup.point, { latitude: 27.7034, longitude: 85.3071 });
    assert.equal(later.body.booking.pickup.address, 'House 12, Secret Lane, Jawalakhel');

    // Someone else cannot see the booking at all.
    assert.equal((await detailsFor(otherRenter, bookingId)).status, 404);
  });

  test('booking from a map result is checked again by the server', async () => {
    const [first] = (await mapSearch({ ...ORIGIN, radiusKm: 30 })).body.items.filter((item) => item.title.endsWith('far'));
    await pool.query("UPDATE equipment SET status = 'inactive' WHERE id = ?", [first.id]);
    const res = await renter.agent.post('/api/bookings').set('X-CSRF-Token', renter.csrf)
      .send({ equipmentId: first.id, startAt: at(30), endAt: at(31) });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'LISTING_NOT_BOOKABLE');
    // A price sent by the client is not accepted.
    await pool.query("UPDATE equipment SET status = 'active' WHERE id = ?", [first.id]);
    const priced = await renter.agent.post('/api/bookings').set('X-CSRF-Token', renter.csrf)
      .send({ equipmentId: first.id, startAt: at(30), endAt: at(31), rentalAmount: '1.00' });
    assert.equal(priced.status, 400);
  });
});

describe('place search', () => {
  const placeSearch = (q) => request(app).get('/api/places/search').query({ q });
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

  test('returns places inside Nepal from the provider, sends an identifying User-Agent, and caches', async () => {
    const calls = [];
    configureGeocoderForTests({
      userAgent: 'EquipShare-tests', url: 'https://geocoder.example/search', minIntervalMs: 0,
      fetch: async (url, options) => {
        calls.push({ url: String(url), userAgent: options.headers['User-Agent'] });
        return reply(200, [
          { display_name: 'Jawalakhel, Lalitpur, Nepal', lat: '27.6724', lon: '85.3134', addresstype: 'neighbourhood' },
          { display_name: 'Somewhere far away', lat: '51.5', lon: '-0.12' },
        ]);
      },
    });
    const first = await placeSearch('Jawalakhel');
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.results, [{ label: 'Jawalakhel, Lalitpur, Nepal', latitude: 27.6724, longitude: 85.3134, kind: 'neighbourhood' }]);
    assert.equal(first.body.cached, false);
    assert.match(first.body.attribution, /OpenStreetMap/);
    assert.equal(calls[0].userAgent, 'EquipShare-tests');
    assert.match(calls[0].url, /countrycodes=np/);
    const second = await placeSearch('jawalakhel');
    assert.equal(second.body.cached, true);
    assert.equal(calls.length, 1);
  });

  test('provider failures are reported, never answered with invented places', async () => {
    configureGeocoderForTests({ userAgent: 'EquipShare-tests', minIntervalMs: 0, fetch: async () => reply(500, {}) });
    const failed = await placeSearch('Pokhara');
    assert.deepEqual([failed.status, failed.body.error.code], [502, 'GEOCODING_FAILED']);
    configureGeocoderForTests({ userAgent: 'EquipShare-tests', minIntervalMs: 0, fetch: async () => { throw new TypeError('fetch failed'); } });
    const offline = await placeSearch('Pokhara');
    assert.deepEqual([offline.status, offline.body.error.code], [502, 'GEOCODING_FAILED']);
    configureGeocoderForTests({ userAgent: null, fetch: async () => reply(200, []) });
    const off = await placeSearch('Pokhara');
    assert.deepEqual([off.status, off.body.error.code], [503, 'GEOCODING_UNAVAILABLE']);
  });

  test('requests to the provider are spaced out, and short or missing text is refused', async () => {
    const times = [];
    configureGeocoderForTests({ userAgent: 'EquipShare-tests', minIntervalMs: 300, fetch: async () => { times.push(Date.now()); return reply(200, []); } });
    await Promise.all([placeSearch('Butwal'), placeSearch('Dharan')]);
    assert.equal(times.length, 2);
    assert.ok(times[1] - times[0] >= 280, `gap ${times[1] - times[0]} ms`);
    assert.equal((await placeSearch('ab')).status, 400);
    assert.equal((await request(app).get('/api/places/search')).status, 400);
    configureGeocoderForTests({ userAgent: undefined, url: undefined, fetch: null, minIntervalMs: undefined });
  });
});
