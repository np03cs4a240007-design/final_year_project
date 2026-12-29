// Module 3 tests: public search, filters, sorting, pagination, visibility, input safety
// and per-listing availability. A fixed fixture is inserted directly so the expected
// results are exact. Every fixture title contains a unique token (T), and every query
// includes T, so other data in the database (e.g. demo listings) cannot affect results.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { createAccount } from '../src/services/auth.service.js';
import { todayInNepal } from '../src/utils/dates.js';
import { rentalQuote } from '../src/utils/money.js';

const TEST_DOMAIN = 'marketplace-test.invalid';
const app = createApp();
const T = `mk${Date.now().toString(36)}`;

const ids = {};
let renterId;

function daysFromToday(days) {
  const [year, month, day] = todayInNepal().split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

const search = (query) => request(app).get('/api/equipment').query({ q: T, ...query });
const titles = (res) => res.body.items.map((item) => item.title.replace(`${T} `, ''));

before(async () => {
  const ownerId = await createAccount({ fullName: 'Market Owner', email: `owner.${T}@${TEST_DOMAIN}`, password: 'Correct-horse-42', role: 'owner' });
  await pool.query("UPDATE user_profiles SET phone = '9800000000', address_line = 'Secret street 1', city = 'Lalitpur' WHERE user_id = ?", [ownerId]);
  const suspendedOwnerId = await createAccount({ fullName: 'Suspended Owner', email: `suspended.${T}@${TEST_DOMAIN}`, password: 'Correct-horse-42', role: 'owner' });
  await pool.query("UPDATE users SET account_status = 'suspended' WHERE id = ?", [suspendedOwnerId]);
  renterId = await createAccount({ fullName: 'Market Renter', email: `renter.${T}@${TEST_DOMAIN}`, password: 'Correct-horse-42', role: 'renter' });

  const [categories] = await pool.query('SELECT id, slug FROM categories');
  const category = Object.fromEntries(categories.map((row) => [row.slug, row.id]));

  // key, title (after T), category, city, rate, condition, status, created day, owner, min days, description
  const fixture = [
    ['A', 'Bosch impact drill', 'power-tools', 'Lalitpur', '450.00', 'good', 'active', 1, ownerId, 1, 'Corded impact drill with a case.'],
    ['B', 'Makita angle grinder', 'power-tools', 'Kathmandu', '400.00', 'excellent', 'active', 2, ownerId, 1, 'Grinder; pairs well with any drill.'],
    ['C', 'Concrete mixer', 'construction-equipment', 'Bhaktapur', '1800.00', 'fair', 'active', 3, ownerId, 2, '120 litre electric drum mixer.'],
    ['D', 'Canon camera body', 'photography-gear', 'Kathmandu', '3500.00', 'excellent', 'active', 4, ownerId, 1, 'Full-frame mirrorless body.'],
    ['E', 'Studio light', 'photography-gear', 'Pokhara', '900.00', 'new', 'active', 5, ownerId, 1, 'Daylight LED light with stand.'],
    ['I', '100% waterproof tent', 'outdoor-equipment', 'Pokhara', '2500.00', 'good', 'active', 6, ownerId, 1, 'Four-person tent with footprint.'],
    ['F', 'Hidden inactive drill', 'power-tools', 'Lalitpur', '300.00', 'good', 'inactive', 7, ownerId, 1, 'Paused by its owner.'],
    ['G', 'Hidden draft drill', 'power-tools', 'Lalitpur', '300.00', 'good', 'draft', 8, ownerId, 1, 'Not published yet.'],
    ['H', 'Hidden suspended-owner drill', 'power-tools', 'Lalitpur', '300.00', 'good', 'active', 9, suspendedOwnerId, 1, 'Owner is suspended.'],
  ];
  for (const [key, title, slug, city, rate, condition, status, day, owner, minDays, description] of fixture) {
    const [result] = await pool.query(
      `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                              min_rental_days, max_rental_days, location_city, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, '3000.00', ?, 14, ?, ?, ?)`,
      [owner, category[slug], `${T} ${title}`, description, condition, rate, minDays, city, status, `2026-01-0${day} 00:00:00.000`],
    );
    ids[key] = result.insertId;
  }
});

after(async () => {
  const like = `%@${TEST_DOMAIN}`;
  const listingIds = Object.values(ids);
  if (listingIds.length > 0) {
    await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [listingIds]);
    await pool.query('DELETE FROM equipment WHERE id IN (?)', [listingIds]);
  }
  await pool.query('DELETE FROM users WHERE email LIKE ?', [like]);
  await pool.end();
});

describe('keyword search', () => {
  test('matches title and description, ranks title matches first by default', async () => {
    const res = await search({ q: `${T} drill` });
    assert.equal(res.status, 200);
    assert.deepEqual(titles(res), ['Bosch impact drill', 'Makita angle grinder']);
    assert.equal(res.body.filters.sort, 'relevance');
  });

  test('every word must match, case-insensitively, with extra spaces ignored', async () => {
    const res = await search({ q: `  ${T}   BOSCH  drill ` });
    assert.deepEqual(titles(res), ['Bosch impact drill']);
    assert.equal(res.body.filters.q, `${T} BOSCH drill`);
  });

  test('% and _ are matched literally, and SQL-like input is harmless', async () => {
    // Unescaped, '%' would be a wildcard and match all 6 listings; escaped it only
    // matches the one title that really contains a percent sign.
    assert.deepEqual(titles(await search({ q: `${T} %` })), ['100% waterproof tent']);
    assert.equal((await search({ q: `${T} _` })).body.total, 0);
    assert.deepEqual(titles(await search({ q: `${T} 100%` })), ['100% waterproof tent']);
    const injection = await search({ q: `${T} ' OR 1=1 --` });
    assert.equal(injection.status, 200);
    assert.equal(injection.body.total, 0);
  });
});

describe('filters', () => {
  test('category and location together', async () => {
    const res = await search({ category: 'photography-gear', city: 'kathmandu' });
    assert.deepEqual(titles(res), ['Canon camera body']);
  });

  test('combined minimum and maximum price, sorted by price', async () => {
    const res = await search({ minRate: '400', maxRate: '1000', sort: 'price_asc' });
    assert.deepEqual(titles(res), ['Makita angle grinder', 'Bosch impact drill', 'Studio light']);
    assert.deepEqual([res.body.filters.minRate, res.body.filters.maxRate], ['400', '1000']);
  });

  test('condition, as one value or a comma-separated list', async () => {
    assert.deepEqual(titles(await search({ condition: 'fair' })), ['Concrete mixer']);
    const res = await search({ condition: 'Excellent, new', sort: 'price_asc' });
    assert.deepEqual(titles(res), ['Makita angle grinder', 'Studio light', 'Canon camera body']);
    assert.deepEqual(res.body.filters.condition, ['excellent', 'new']);
  });

  test('an unknown (but well-formed) category simply has no results', async () => {
    const res = await search({ category: 'no-such-category' });
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 0);
  });
});

describe('sorting and pagination', () => {
  test('newest first, split across pages with correct metadata', async () => {
    const pages = await Promise.all([1, 2, 3, 4].map((page) => search({ sort: 'newest', pageSize: 2, page })));
    assert.deepEqual(pages.map(titles), [
      ['100% waterproof tent', 'Studio light'],
      ['Canon camera body', 'Concrete mixer'],
      ['Makita angle grinder', 'Bosch impact drill'],
      [],
    ]);
    for (const res of pages) {
      assert.equal(res.body.total, 6);
      assert.equal(res.body.totalPages, 3);
      assert.equal(res.body.pageSize, 2);
    }
  });

  test('price high to low', async () => {
    const res = await search({ sort: 'price_desc' });
    assert.deepEqual(titles(res).slice(0, 3), ['Canon camera body', '100% waterproof tent', 'Concrete mixer']);
  });

  test('relevance without a keyword falls back to newest', async () => {
    const res = await request(app).get('/api/equipment').query({ sort: 'relevance', pageSize: 1 });
    assert.equal(res.status, 200);
    assert.equal(res.body.filters.sort, 'newest');
  });
});

describe('public visibility and privacy', () => {
  test('inactive, draft and suspended-owner listings never appear', async () => {
    assert.equal((await search({ q: `${T} hidden` })).body.total, 0);
    const all = await search({ pageSize: 48 });
    assert.ok(!titles(all).some((title) => title.startsWith('Hidden')));
    for (const key of ['F', 'G', 'H']) {
      assert.equal((await request(app).get(`/api/equipment/${ids[key]}`)).status, 404, key);
    }
  });

  test('results carry owner display info only, never contact or private fields', async () => {
    const res = await search({ q: `${T} bosch` });
    const [item] = res.body.items;
    assert.deepEqual(Object.keys(item.owner).sort(), ['city', 'fullName', 'id']);
    assert.equal(item.owner.fullName, 'Market Owner');
    const serialized = JSON.stringify(res.body);
    for (const secret of ['9800000000', 'Secret street', `owner.${T}@`, 'pickup']) {
      assert.ok(!serialized.includes(secret), `leaked ${secret}`);
    }

    const details = await request(app).get(`/api/equipment/${ids.A}`);
    const detailText = JSON.stringify(details.body);
    assert.ok(!detailText.includes('9800000000') && !detailText.includes('Secret street') && !detailText.includes('@'));
  });

  test('results without dates make no availability claim', async () => {
    const res = await search({ q: `${T} bosch` });
    assert.deepEqual(res.body.items[0].availability, { status: 'unknown', reason: null });
  });
});

describe('invalid filters fail safely', () => {
  const cases = [
    [{ sort: 'popular' }, 'sort'],
    [{ page: '0' }, 'page'],
    [{ page: 'abc' }, 'page'],
    [{ pageSize: '500' }, 'pageSize'],
    [{ minRate: 'abc' }, 'minRate'],
    [{ maxRate: '-5' }, 'maxRate'],
    [{ minRate: '900', maxRate: '100' }, 'maxRate'],
    [{ condition: 'broken' }, 'condition.0'],
    [{ category: '../etc/passwd' }, 'category'],
    [{ from: '2020-01-01', to: '2020-01-02' }, 'from'],
    [{ from: '2099-02-30', to: '2099-03-01' }, 'from'],
    [{ from: daysFromToday(5) }, 'to'],
    [{ from: daysFromToday(9), to: daysFromToday(5) }, 'to'],
    [{ q: 'x'.repeat(101) }, 'q'],
    [{ q: ['drill', 'saw'] }, 'q'],
  ];
  for (const [query, field] of cases) {
    test(`${JSON.stringify(query)} -> 400 on ${field}`, async () => {
      const res = await request(app).get('/api/equipment').query(query);
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.details.some((detail) => detail.field === field), JSON.stringify(res.body.error.details));
    });
  }
});

describe('availability for a period', () => {
  // Nepal local time on a day relative to today, as an ISO instant with offset.
  const at = (days, time = '09:00') => `${daysFromToday(days)}T${time}:00+05:45`;
  const check = (key, startAt, endAt) => request(app).get(`/api/equipment/${ids[key]}/availability`).query({ startAt, endAt });
  const midnight = (days) => new Date(`${daysFromToday(days)}T00:00:00+05:45`).toISOString();

  test('a free period is available, with a server-computed price', async () => {
    const res = await check('A', at(10), at(13));
    assert.equal(res.status, 200);
    const { availability } = res.body;
    assert.equal(availability.available, true);
    assert.deepEqual(availability.reasons, []);
    assert.equal(availability.durationMinutes, 3 * 24 * 60);
    assert.deepEqual(availability.quote, {
      pricingUnit: 'day', rentalRate: '450.00', rentalDays: 3,
      rentalAmount: '1350.00', depositAmount: '3000.00', totalDue: '4350.00',
    });
  });

  test('a started 24-hour period is charged as a full day', async () => {
    const res = await check('A', at(10, '09:00'), at(11, '10:30'));
    assert.equal(res.body.availability.quote.rentalDays, 2);
    assert.equal(res.body.availability.quote.rentalAmount, '900.00');
  });

  test('owner blocks, approved bookings and live pending requests block; expired requests do not', async () => {
    await pool.query(
      "INSERT INTO equipment_blocked_dates (equipment_id, start_date, end_date, reason, created_by) SELECT ?, ?, ?, 'Private servicing note', owner_id FROM equipment WHERE id = ?",
      [ids.B, daysFromToday(20), daysFromToday(22), ids.B],
    );
    const blocked = await check('B', at(21), at(25));
    assert.equal(blocked.body.availability.available, false);
    // The block covers whole Nepal days: 00:00 on day 20 until 00:00 on day 23.
    assert.deepEqual(blocked.body.availability.conflicts, [{ startAt: midnight(20), endAt: midnight(23) }]);
    assert.ok(!JSON.stringify(blocked.body).includes('Private servicing note'), 'block reasons stay private');

    const insertBooking = (status, start, end, ref, expiresAt = null) => pool.query(
      `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                             daily_rate, rental_amount, deposit_amount, status, expires_at)
       VALUES (?, ?, ?, ?, ?, 1, 900.00, 900.00, 3000.00, ?, ?)`,
      [ref, ids.E, renterId, new Date(start), new Date(end), status, expiresAt],
    );
    await insertBooking('approved', at(30), at(31), `A${T}`.slice(0, 10));
    await insertBooking('pending', at(40), at(41), `P${T}`.slice(0, 10), new Date(Date.now() + 3_600_000));
    await insertBooking('pending', at(50), at(51), `X${T}`.slice(0, 10), new Date(Date.now() - 60_000));
    assert.equal((await check('E', at(30, '12:00'), at(32))).body.availability.available, false, 'approved blocks');
    assert.equal((await check('E', at(40), at(41))).body.availability.available, false, 'live pending blocks');
    assert.equal((await check('E', at(50), at(51))).body.availability.available, true, 'expired pending does not block');
    // Half-open: a rental may start exactly when the approved one ends.
    assert.equal((await check('E', at(31), at(32))).body.availability.available, true, 'back-to-back is allowed');
  });

  test('rental length limits are enforced', async () => {
    const res = await check('C', at(10), at(10, '18:00'));
    assert.equal(res.body.availability.available, false);
    assert.match(res.body.availability.reasons[0], /minimum rental/i);
  });

  test('invalid periods and non-public listings are rejected', async () => {
    assert.equal((await request(app).get(`/api/equipment/${ids.A}/availability`)).status, 400);
    assert.equal((await check('A', '2020-01-01T09:00:00+05:45', '2020-01-03T09:00:00+05:45')).status, 400);
    assert.equal((await check('A', at(12), at(10))).status, 400);
    assert.equal((await check('A', `${daysFromToday(10)}T09:00:00`, at(12))).status, 400, 'a time without a zone is rejected');
    assert.equal((await check('F', at(10), at(12))).status, 404);
    assert.equal((await check('H', at(10), at(12))).status, 404);
  });

  test('quotes use exact decimal arithmetic', () => {
    const quote = rentalQuote({ rentalRate: '333.33', depositAmount: '0.10', pricingUnit: 'day' }, 3);
    assert.equal(quote.rentalAmount, '999.99');
    assert.equal(quote.totalDue, '1000.09');
  });
});
