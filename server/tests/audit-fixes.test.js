// Regression tests for defects found in the integration audit (docs/AUDIT.md):
//   D1 public listing photos kept EXIF/text metadata and accepted broken files
//   D2 production delivery: SPA fallback, CSP allowing photo previews, camera policy
//   D3 approved bookings never picked up could not be closed by the owner
//   D4 booking requests and reports had no rate limit
// Accounts use the reserved @audit-test.invalid domain and are removed afterwards.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { pool } from '../src/db/pool.js';
import { crc32 } from '../src/utils/imageInspect.js';
import { todayInNepal } from '../src/utils/dates.js';

const TEST_DOMAIN = 'audit-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 1000, registerLimit: 1000 } });
const T = `au${Date.now().toString(36)}`;
let counter = 0;
const unique = () => `${T}${(counter += 1)}`;
const listingIds = [];
let owner;
let renter;
let categoryId;

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(text) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(4, 0); header.writeUInt32BE(3, 4); header[8] = 8; header[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 3 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(12, 120)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header),
    ...(text ? [chunk('tEXt', Buffer.from(`Location\0${text}`, 'latin1'))] : []), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

async function signUp(role, appInstance = app) {
  const agent = request.agent(appInstance);
  const res = await agent.post('/api/auth/register').send({ fullName: `Test ${role}`, email: `${role}.${unique()}@${TEST_DOMAIN}`, password: PASSWORD, role });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { agent, csrf: res.body.csrfToken, user: res.body.user };
}
async function newListing() {
  const [result] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, status)
     VALUES (?, ?, ?, 'Equipment used by the audit tests.', 'good', 500.00, 0.00, 1, 30, 'Lalitpur', 'active')`,
    [owner.user.id, categoryId, `${T} item ${unique()}`],
  );
  listingIds.push(result.insertId);
  return result.insertId;
}
const post = (actor, url, body = {}) => actor.agent.post(url).set('X-CSRF-Token', actor.csrf).send(body);
function daysFromToday(days) {
  const [y, m, d] = todayInNepal().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

before(async () => {
  categoryId = (await pool.query("SELECT id FROM categories WHERE slug = 'power-tools'"))[0][0].id;
  [owner, renter] = await Promise.all([signUp('owner'), signUp('renter')]);
});

after(async () => {
  const like = `%@${TEST_DOMAIN}`;
  try {
    if (listingIds.length > 0) {
      const [images] = await pool.query('SELECT file_path FROM equipment_images WHERE equipment_id IN (?)', [listingIds]);
      await Promise.all(images.map((image) => rm(path.join(env.uploadDir, image.file_path), { force: true })));
      await pool.query('DELETE ev FROM report_events ev JOIN user_reports r ON r.id = ev.report_id WHERE r.equipment_id IN (?)', [listingIds]);
      await pool.query('DELETE FROM user_reports WHERE equipment_id IN (?)', [listingIds]);
      await pool.query('DELETE x FROM booking_status_history x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
      await pool.query('DELETE x FROM deposit_refunds x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
      await pool.query('DELETE x FROM deposit_claims x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
      await pool.query(`DELETE ev FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id
                        JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`, [listingIds]);
      await pool.query('DELETE r FROM payment_records r JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
      await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [listingIds]);
      await pool.query('DELETE FROM equipment_images WHERE equipment_id IN (?)', [listingIds]);
      await pool.query('DELETE FROM equipment WHERE id IN (?)', [listingIds]);
      await Promise.all(listingIds.map((id) => rm(path.join(env.uploadDir, 'equipment', String(id)), { recursive: true, force: true })));
    }
    await pool.query('DELETE FROM users WHERE email LIKE ?', [like]);
  } finally {
    await pool.end();
  }
});

describe('D1: public listing photos', () => {
  test('metadata is removed before a listing photo is published, and broken images are refused', async () => {
    const listingId = await newListing();
    const upload = (buffer, name = 'photo.png') => owner.agent.post(`/api/equipment/${listingId}/images`)
      .set('X-CSRF-Token', owner.csrf).attach('photos', buffer, { filename: name, contentType: 'image/png' });

    const res = await upload(png('27.7172, 85.3240 (home)'));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const served = await request(app).get(res.body.images[0].url).buffer(true).parse((r, cb) => {
      const parts = []; r.on('data', (c) => parts.push(c)); r.on('end', () => cb(null, Buffer.concat(parts)));
    });
    assert.equal(served.status, 200);
    assert.ok(!served.body.includes(Buffer.from('85.3240')), 'location text removed from the public file');
    assert.ok(served.body.equals(png()), 'the image itself is unchanged');
    assert.equal(res.body.images[0].sizeBytes, png().length);

    const truncated = png().subarray(0, 40);
    const broken = await upload(truncated);
    assert.deepEqual([broken.status, broken.body.error.code], [400, 'INVALID_IMAGE']);
    const notImage = await upload(Buffer.from('plain text pretending to be a picture'), 'x.png');
    assert.deepEqual([notImage.status, notImage.body.error.code], [400, 'UNSUPPORTED_FILE_TYPE']);
  });
});

describe('D2: production delivery', () => {
  test('the server can deliver the built frontend with a CSP that allows previews, QR images and the camera', async () => {
    const dist = await mkdtemp(path.join(os.tmpdir(), 'equipshare-dist-'));
    try {
      await writeFile(path.join(dist, 'index.html'), '<!doctype html><title>EquipShare</title><div id="root"></div>');
      const prod = createApp({ clientDistDir: dist });
      const page = await request(prod).get('/bookings/123');
      assert.equal(page.status, 200);
      assert.match(page.text, /<div id="root">/, 'client-side routes load index.html');
      const csp = page.headers['content-security-policy'];
      assert.match(csp, /img-src 'self' data: blob:/);
      assert.match(csp, /font-src 'self' https:\/\/fonts\.gstatic\.com/);
      assert.match(csp, /frame-ancestors 'none'/);
      // Geolocation is allowed for this origin only (the map's "Use my location"; the browser still asks).
      assert.equal(page.headers['permissions-policy'], 'camera=(self), microphone=(), geolocation=(self)');
      assert.match(csp, /img-src 'self' data: blob: https:\/\/tile\.openstreetmap\.org/, 'map tiles');
      // API and upload paths are never answered with the page.
      const api = await request(prod).get('/api/does-not-exist');
      assert.deepEqual([api.status, api.body.error.code], [404, 'NOT_FOUND']);
      assert.equal((await request(prod).get('/uploads/none.png')).status, 404);
    } finally {
      await rm(dist, { recursive: true, force: true });
    }
  });
});

describe('D3: approved bookings that were never collected', () => {
  test('the owner can close one once its period has ended, but not while it is running', async () => {
    const listingId = await newListing();
    const insert = async (startMinutes) => (await pool.query(
      `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days, daily_rate, rental_amount, deposit_amount, status)
       VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, UTC_TIMESTAMP() + INTERVAL ? MINUTE + INTERVAL 1 DAY, 1, 500.00, 500.00, 0.00, 'approved')`,
      [`U${unique()}`.slice(-10), listingId, renter.user.id, startMinutes, startMinutes],
    ))[0].insertId;

    const running = await insert(-60);
    const runningView = (await owner.agent.get(`/api/bookings/${running}`)).body.booking;
    assert.ok(!runningView.allowedActions.includes('cancel'));
    assert.equal((await post(owner, `/api/bookings/${running}/cancel`, { reason: 'Renter has not come yet.' })).body.error.code, 'RENTAL_STARTED');

    const missed = await insert(-3 * 1440);
    assert.ok((await owner.agent.get(`/api/bookings/${missed}`)).body.booking.allowedActions.includes('cancel'));
    assert.equal((await post(owner, `/api/bookings/${missed}/cancel`)).status, 400, 'a reason is required');
    const closed = await post(owner, `/api/bookings/${missed}/cancel`, { reason: 'Renter never came to collect the item.' });
    assert.equal(closed.status, 200, JSON.stringify(closed.body));
    assert.equal(closed.body.booking.status, 'cancelled');
    assert.equal(closed.body.booking.history.at(-1).note, 'Renter never came to collect the item.');
    // The renter still cannot cancel inside the 24-hour cutoff.
    const other = await insert(-3 * 1440 - 10);
    assert.equal((await post(renter, `/api/bookings/${other}/cancel`)).body.error.code, 'CANCELLATION_WINDOW_CLOSED');
  });
});

describe('D4: rate limits', () => {
  test('booking requests and reports are rate limited per network', async () => {
    const limited = createApp({ rateLimits: { bookingRequestLimit: 2, reportLimit: 1, registerLimit: 100 } });
    const r = await signUp('renter', limited);
    const listingId = await newListing();
    const results = [];
    for (let i = 0; i < 3; i += 1) {
      results.push((await post(r, '/api/bookings', { equipmentId: listingId, startAt: `${daysFromToday(10 + i * 3)}T09:00:00+05:45`, endAt: `${daysFromToday(11 + i * 3)}T09:00:00+05:45` })).status);
    }
    assert.deepEqual(results, [201, 201, 429]);
    const body = { targetType: 'equipment', targetId: listingId, category: 'other', description: 'A detailed description of the problem for review.' };
    assert.equal((await post(r, '/api/reports', body)).status, 201);
    const second = await post(r, '/api/reports', { ...body, category: 'damage' });
    assert.deepEqual([second.status, second.body.error.code], [429, 'TOO_MANY_ATTEMPTS']);
  });
});
