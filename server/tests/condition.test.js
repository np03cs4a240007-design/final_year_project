// Module 7 tests: before-pickup and after-return condition reports. Submission windows tied
// to the QR handover, access control, file validation, private photo storage, immutability
// and corrections, wrong-booking references, and the booking timeline.
// Accounts use the reserved @condition-test.invalid domain and are removed afterwards.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { pool } from '../src/db/pool.js';
import { createAccount } from '../src/services/auth.service.js';
import { crc32 } from '../src/utils/imageInspect.js';
import { deletePrivateFile } from '../src/utils/privateFiles.js';

const TEST_DOMAIN = 'condition-test.invalid';
const PASSWORD = 'Correct-horse-42';
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 100, registerLimit: 100, passwordLimit: 100, handoverLimit: 1000, handoverCodeLimit: 1000 } });
const T = `cr${Date.now().toString(36)}`;
let counter = 0;
const unique = () => `${T}${(counter += 1)}`;

// ---------------------------------------------------------------- image fixtures

function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

// A real, decodable RGB PNG with a coloured pattern, optionally carrying a text chunk.
function makePng({ width = 24, height = 16, seed = 1, text = null, declaredWidth = width } = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(declaredWidth, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x += 1) row.set([(x * 10 + seed * 40) % 256, (y * 15) % 256, (seed * 90) % 256], 1 + x * 3);
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    ...(text ? [pngChunk('tEXt', Buffer.from(`Comment\0${text}`, 'latin1'))] : []),
    pngChunk('IDAT', deflateSync(Buffer.concat(rows))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// A structurally valid JPEG (markers, frame header, scan, end) with an EXIF segment that
// carries a fake GPS position. Its entropy data is not a real picture.
function makeJpegWithExif() {
  const segment = (marker, payload) => {
    const length = Buffer.alloc(2);
    length.writeUInt16BE(payload.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), length, payload]);
  };
  const frame = Buffer.from([8, 0, 16, 0, 24, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    segment(0xe1, Buffer.from('Exif\0\0GPSLatitude=27.7172;GPSLongitude=85.3240;Serial=SN-998877', 'latin1')),
    segment(0xfe, Buffer.from('camera comment', 'latin1')),
    segment(0xc0, frame),
    segment(0xda, Buffer.from([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])),
    Buffer.from([0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc]),
    Buffer.from([0xff, 0xd9]),
  ]);
}

const binary = (res, callback) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

// ---------------------------------------------------------------- accounts and bookings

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
const bookingIds = [];

async function newListing(ownerId = owner.user.id) {
  const [result] = await pool.query(
    `INSERT INTO equipment (owner_id, category_id, title, description, condition_grade, rental_rate, deposit_amount,
                            min_rental_days, max_rental_days, location_city, status)
     VALUES (?, ?, ?, 'Equipment used by the condition tests.', 'good', 500.00, 2000.00, 1, 30, 'Lalitpur', 'active')`,
    [ownerId, categoryId, `${T} item ${unique()}`],
  );
  listingIds.push(result.insertId);
  return result.insertId;
}

// An approved booking starting `startMinutes` from now (inserted directly: the API refuses past times).
async function insertBooking({ startMinutes = -30, renterId = renter.user.id, ownerId = owner.user.id } = {}) {
  const listingId = await newListing(ownerId);
  const [result] = await pool.query(
    `INSERT INTO bookings (booking_reference, equipment_id, renter_id, start_at, end_at, rental_days,
                           daily_rate, rental_amount, deposit_amount, status)
     VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, UTC_TIMESTAMP() + INTERVAL ? MINUTE + INTERVAL 2 DAY, 2, 500.00, 1000.00, 2000.00, 'approved')`,
    [`C${unique()}`.slice(-10), listingId, renterId, startMinutes, startMinutes],
  );
  bookingIds.push(result.insertId);
  return result.insertId;
}

const post = (actor, url, body = {}) => actor.agent.post(url).set('X-CSRF-Token', actor.csrf).send(body);
const reports = (actor, bookingId) => actor.agent.get(`/api/bookings/${bookingId}/condition-reports`);
const download = (actor, url) => actor.agent.get(url).buffer(true).parse(binary);

// Multipart submission. files: [{ buffer, name, type }].
function submit(actor, bookingId, { stage = 'pickup', grade = 'good', notes = 'Clean, no scratches, powers on.', files = [{ buffer: makePng() }], extra = {} } = {}) {
  let req = actor.agent.post(`/api/bookings/${bookingId}/condition-reports`).set('X-CSRF-Token', actor.csrf)
    .field('stage', stage).field('conditionGrade', grade).field('notes', notes);
  for (const [key, value] of Object.entries(extra)) req = req.field(key, value);
  files.forEach((file, i) => {
    req = req.attach(file.field ?? 'photos', file.buffer, { filename: file.name ?? `photo-${i}.png`, contentType: file.type ?? 'image/png' });
  });
  return req;
}

function amend(actor, bookingId, reportId, { note = 'Also a small dent on the left side.', files = [] } = {}) {
  let req = actor.agent.post(`/api/bookings/${bookingId}/condition-reports/${reportId}/amendments`).set('X-CSRF-Token', actor.csrf).field('note', note);
  for (const file of files) req = req.attach('photos', file.buffer, { filename: file.name ?? 'extra.png', contentType: file.type ?? 'image/png' });
  return req;
}

async function handover(bookingId) {
  const code = await post(renter, `/api/bookings/${bookingId}/handover/code`);
  assert.equal(code.status, 201, JSON.stringify(code.body));
  const res = await post(owner, '/api/handovers/confirm', { token: code.body.handoverCode.qrPayload });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.handover;
}

async function storedFiles(bookingId) {
  try {
    return await readdir(path.join(env.privateUploadDir, 'condition-reports', String(bookingId)));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
async function reportRows(bookingId) {
  const [rows] = await pool.query('SELECT * FROM condition_reports WHERE booking_id = ?', [bookingId]);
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
  if (listingIds.length > 0) {
    const [photos] = await pool.query(
      `SELECT p.storage_key FROM condition_report_photos p JOIN condition_reports r ON r.id = p.report_id
         JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`, [listingIds]);
    await Promise.all(photos.map((p) => deletePrivateFile(p.storage_key)));
    // Deposit claims can reference condition reports.
    await pool.query('DELETE x FROM deposit_claims x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
    const byReport = (table) => `DELETE x FROM ${table} x JOIN condition_reports r ON r.id = x.report_id JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`;
    const byBooking = (table) => `DELETE x FROM ${table} x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)`;
    await pool.query(byReport('condition_report_photos'), [listingIds]);
    await pool.query(byReport('condition_report_amendments'), [listingIds]);
    await pool.query(byBooking('condition_reports'), [listingIds]);
    await pool.query(byBooking('handover_rejections'), [listingIds]);
    await pool.query(byBooking('handover_events'), [listingIds]);
    await pool.query(byBooking('handover_tokens'), [listingIds]);
    await pool.query('DELETE x FROM deposit_refunds x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
    await pool.query('DELETE x FROM deposit_claims x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)', [listingIds]);
    await pool.query(`DELETE ev FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id
                      JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`, [listingIds]);
    await pool.query(byBooking('payment_records'), [listingIds]);
    await pool.query(byBooking('booking_status_history'), [listingIds]);
    await pool.query('DELETE FROM bookings WHERE equipment_id IN (?)', [listingIds]);
    await pool.query('DELETE FROM equipment WHERE id IN (?)', [listingIds]);
  }
  await pool.query('DELETE r FROM handover_rejections r JOIN users u ON u.id = r.attempted_by WHERE u.email LIKE ?', [like]);
  await pool.query('DELETE FROM users WHERE email LIKE ?', [like]);
  await pool.end();
});

// ---------------------------------------------------------------- tests

describe('before-and-after records through the QR handover lifecycle', () => {
  test('both parties record before pickup and after return; the records appear side by side and in the booking history', async (t) => {
    const bookingId = await insertBooking();

    // Nothing recorded yet: both slots are missing, not filled with placeholders.
    const empty = (await reports(renter, bookingId)).body.conditionReports;
    assert.deepEqual(empty.stages.pickup.reports, { owner: null, renter: null });
    assert.equal(empty.stages.pickup.canSubmit, true);
    assert.equal(empty.stages.return.canSubmit, false);
    assert.match(empty.stages.return.window.reason, /once the pickup has been verified/);
    assert.match(empty.disclaimer, /not, by themselves, proof/);

    // Before pickup: owner (2 PNGs) and renter (JPEG).
    const before = Date.now();
    const ownerPickup = await submit(owner, bookingId, { notes: 'Drill and two batteries, case latch slightly loose.', files: [{ buffer: makePng({ seed: 1 }) }, { buffer: makePng({ seed: 2 }) }] });
    assert.equal(ownerPickup.status, 201, JSON.stringify(ownerPickup.body));
    const report = ownerPickup.body.report;
    assert.deepEqual([report.stage, report.submittedBy.role, report.submittedBy.fullName, report.bookingStatusAtSubmission], ['pickup', 'owner', 'Test owner', 'approved']);
    assert.equal(report.photos.length, 2);
    assert.match(report.photos[0].url, new RegExp(`^/api/bookings/${bookingId}/condition-photos/\\d+$`));
    const at = new Date(report.submittedAt).getTime();
    assert.ok(at >= before - 1000 && at <= Date.now() + 1000, 'server timestamp');
    const renterPickup = await submit(renter, bookingId, { grade: 'fair', notes: 'Scuff on the handle, battery 2 charges slowly.', files: [{ buffer: makeJpegWithExif(), name: 'IMG_0001.jpg', type: 'image/jpeg' }] });
    assert.equal(renterPickup.status, 201, JSON.stringify(renterPickup.body));

    const pickup = await handover(bookingId);

    // After return: renter while the item is out, owner after the QR return.
    const renterReturn = await submit(renter, bookingId, { stage: 'return', notes: 'Returned cleaned, same scuff as at pickup.' });
    assert.equal(renterReturn.status, 201, JSON.stringify(renterReturn.body));
    assert.equal(renterReturn.body.report.bookingStatusAtSubmission, 'active');
    const returned = await handover(bookingId);
    const ownerReturn = await submit(owner, bookingId, { stage: 'return', grade: 'damaged', notes: 'New crack on the battery cover, see photo 1.' });
    assert.equal(ownerReturn.status, 201, JSON.stringify(ownerReturn.body));
    assert.equal(ownerReturn.body.report.bookingStatusAtSubmission, 'returned');

    // Everyone involved (and admins) sees all four, matched to the handover times.
    for (const viewer of [renter, owner, admin]) {
      const view = (await reports(viewer, bookingId)).body.conditionReports;
      for (const stage of ['pickup', 'return']) for (const party of ['owner', 'renter']) assert.ok(view.stages[stage].reports[party], `${stage}/${party}`);
      assert.equal(view.stages.pickup.handoverVerifiedAt, pickup.verifiedAt);
      assert.equal(view.stages.return.handoverVerifiedAt, returned.verifiedAt);
      assert.equal(view.stages.pickup.reports.owner.recordedBeforeHandover, true, 'recorded before the pickup');
      assert.equal(view.stages.return.reports.renter.recordedBeforeHandover, true, 'recorded while the item was out');
      assert.equal(view.stages.return.reports.owner.recordedBeforeHandover, false, 'recorded after the return');
    }

    // The booking history shows the reports between the status changes, in time order.
    const history = (await owner.agent.get(`/api/bookings/${bookingId}`)).body.booking.history;
    const sequence = history.map((h) => (h.kind === 'status' ? h.toStatus : `${h.stage}-report:${h.by}`));
    assert.deepEqual(sequence, ['pickup-report:owner', 'pickup-report:renter', 'active', 'return-report:renter', 'returned', 'return-report:owner']);
    for (let i = 1; i < history.length; i += 1) assert.ok(new Date(history[i - 1].at) <= new Date(history[i].at));

    for (const entry of history) t.diagnostic(`${new Date(entry.at).toISOString()}  ${entry.kind.padEnd(19)} ${(entry.toStatus ?? entry.stage).padEnd(8)} by ${entry.by}: ${entry.note ?? ''}`);
  });
});

describe('access', () => {
  test('only the renter, the owner and administrators can see reports and photos; admins cannot submit', async () => {
    const bookingId = await insertBooking();
    const { body } = await submit(owner, bookingId);
    const photoUrl = body.report.photos[0].url;

    for (const outsider of [otherRenter, otherOwner]) {
      assert.equal((await reports(outsider, bookingId)).status, 404);
      assert.equal((await download(outsider, photoUrl)).status, 404);
      assert.equal((await submit(outsider, bookingId)).status, 404);
    }
    assert.equal((await request(app).get(`/api/bookings/${bookingId}/condition-reports`)).status, 401);
    assert.equal((await request(app).get(photoUrl)).status, 401);
    assert.equal((await request(app).post(`/api/bookings/${bookingId}/condition-reports`).field('stage', 'pickup')).status, 401);

    assert.equal((await reports(admin, bookingId)).status, 200);
    assert.equal((await download(admin, photoUrl)).status, 200);
    const adminSubmit = await submit(admin, bookingId);
    assert.equal(adminSubmit.status, 403);
    assert.equal(adminSubmit.body.error.code, 'CONDITION_PARTIES_ONLY');
  });

  test('photos are stored privately: not under /uploads, and storage paths are never sent', async () => {
    const bookingId = await insertBooking();
    const { body } = await submit(renter, bookingId);
    const [[row]] = await pool.query('SELECT storage_key FROM condition_report_photos WHERE id = ?', [body.report.photos[0].id]);
    assert.ok(!JSON.stringify(body).includes(row.storage_key));
    assert.equal((await request(app).get(`/uploads/${row.storage_key}`)).status, 404);
    assert.equal((await request(app).get(`/private-uploads/${row.storage_key}`)).status, 404);
    const res = await download(renter, body.report.photos[0].url);
    assert.equal(res.headers['cache-control'], 'private, no-store');
  });
});

describe('file validation', () => {
  test('invalid files are rejected and nothing is stored', async () => {
    const bookingId = await insertBooking();
    const goodPng = makePng();
    const corrupted = Buffer.from(goodPng);
    corrupted[corrupted.length - 20] ^= 0xff; // breaks a chunk CRC
    const cases = [
      [{ files: [{ buffer: Buffer.from('this is not a picture at all'), name: 'evil.jpg', type: 'image/jpeg' }] }, 400, 'UNSUPPORTED_FILE_TYPE'],
      [{ files: [{ buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), name: 'x.svg', type: 'image/svg+xml' }] }, 400, 'UNSUPPORTED_FILE_TYPE'],
      [{ files: [{ buffer: goodPng.subarray(0, goodPng.length - 30) }] }, 400, 'INVALID_IMAGE'],
      [{ files: [{ buffer: corrupted }] }, 400, 'INVALID_IMAGE'],
      [{ files: [{ buffer: makeJpegWithExif().subarray(0, 60), type: 'image/jpeg' }] }, 400, 'INVALID_IMAGE'],
      [{ files: [{ buffer: makePng({ declaredWidth: 20000 }) }] }, 400, 'INVALID_IMAGE'],
      [{ files: [{ buffer: Buffer.concat([goodPng, Buffer.alloc(5 * 1024 * 1024)]) }] }, 413, 'FILE_TOO_LARGE'],
      [{ files: Array.from({ length: 9 }, () => ({ buffer: goodPng })) }, 400, 'TOO_MANY_PHOTOS'],
      [{ files: [] }, 400, 'NO_PHOTOS'],
      [{ files: [{ buffer: goodPng, field: 'attachments' }] }, 400, 'UNEXPECTED_FILE_FIELD'],
      // One bad file sinks the whole submission, even alongside good ones.
      [{ files: [{ buffer: goodPng }, { buffer: Buffer.from('MZ fake executable header....'), name: 'tool.png' }] }, 400, 'UNSUPPORTED_FILE_TYPE'],
    ];
    for (const [options, status, code] of cases) {
      const res = await submit(renter, bookingId, options);
      assert.equal(res.status, status, `${code}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error.code, code);
    }
    assert.equal((await reportRows(bookingId)).length, 0);
    assert.deepEqual(await storedFiles(bookingId), []);
  });

  test('photo metadata such as EXIF GPS location is removed; the image data is kept and hashed', async () => {
    const bookingId = await insertBooking();
    const jpeg = makeJpegWithExif();
    const png = makePng({ text: 'Location: 27.7172, 85.3240' });
    const res = await submit(renter, bookingId, { files: [{ buffer: jpeg, name: 'a.jpg', type: 'image/jpeg' }, { buffer: png }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const [jpegPhoto, pngPhoto] = res.body.report.photos;

    const storedJpeg = (await download(renter, jpegPhoto.url)).body;
    assert.ok(!storedJpeg.includes(Buffer.from('GPSLatitude')) && !storedJpeg.includes(Buffer.from('camera comment')));
    assert.ok(storedJpeg.includes(Buffer.from([0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc])), 'scan data unchanged');
    // Exactly the APP1 (EXIF) and COM segments are gone: marker + length + payload each.
    const app1 = 4 + 'Exif\0\0GPSLatitude=27.7172;GPSLongitude=85.3240;Serial=SN-998877'.length;
    const comment = 4 + 'camera comment'.length;
    assert.equal(storedJpeg.length, jpeg.length - app1 - comment);
    assert.deepEqual([jpegPhoto.width, jpegPhoto.height, jpegPhoto.mimeType], [24, 16, 'image/jpeg']);

    const storedPng = (await download(renter, pngPhoto.url)).body;
    assert.ok(!storedPng.includes(Buffer.from('Location')));
    assert.ok(storedPng.equals(makePng()), 'identical to the same PNG without its text chunk');
  });
});

describe('wrong booking and wrong stage', () => {
  test('reports, photos and corrections cannot be attached to or read through another booking', async () => {
    const mine = await insertBooking();
    const someoneElses = await insertBooking({ renterId: otherRenter.user.id });
    const otherOwnersBooking = await insertBooking({ ownerId: otherOwner.user.id });

    assert.equal((await submit(renter, someoneElses)).status, 404, 'renter of another booking');
    assert.equal((await submit(owner, otherOwnersBooking)).status, 404, 'owner of another listing');

    // The owner takes part in both bookings, yet a photo or report of one cannot be used through the other.
    const report = (await submit(owner, mine)).body.report;
    const crossPhoto = await download(owner, `/api/bookings/${someoneElses}/condition-photos/${report.photos[0].id}`);
    assert.equal(crossPhoto.status, 404);
    assert.equal(crossPhoto.body.error?.code ?? JSON.parse(crossPhoto.body.toString()).error.code, 'PHOTO_NOT_FOUND');
    const crossAmend = await amend(owner, someoneElses, report.id);
    assert.equal(crossAmend.status, 404);
    assert.equal(crossAmend.body.error.code, 'REPORT_NOT_FOUND');

    // The client cannot name a different booking, submitter or time in the form.
    for (const extra of [{ bookingId: String(someoneElses) }, { submittedBy: String(renter.user.id) }, { createdAt: '2020-01-01T00:00:00Z' }]) {
      assert.equal((await submit(owner, mine, { extra })).status, 400, JSON.stringify(extra));
    }
    assert.equal((await reportRows(someoneElses)).length, 0);
  });

  test('a report for a stage that is not open is refused, never filed under another stage', async () => {
    const tooEarly = await insertBooking({ startMinutes: 180 });
    const early = await submit(renter, tooEarly);
    assert.equal(early.status, 409);
    assert.equal(early.body.error.code, 'CONDITION_STAGE_CLOSED');
    assert.match(early.body.error.message, /open at/);

    const bookingId = await insertBooking();
    const returnBeforePickup = await submit(renter, bookingId, { stage: 'return' });
    assert.equal(returnBeforePickup.body.error.code, 'CONDITION_STAGE_CLOSED');

    const pickup = await handover(bookingId);
    // Inside the grace period after the QR pickup a before-pickup report is still accepted...
    assert.equal((await submit(owner, bookingId)).status, 201);
    // ...but not once it has passed (the event time is moved back to simulate the clock).
    await pool.query('UPDATE handover_events SET verified_at = verified_at - INTERVAL 2 HOUR WHERE booking_id = ? AND stage = ?', [bookingId, 'pickup']);
    const late = await submit(renter, bookingId);
    assert.equal(late.status, 409);
    assert.equal(late.body.error.code, 'CONDITION_STAGE_CLOSED');
    assert.ok(pickup.verifiedAt);

    await handover(bookingId);
    await pool.query('UPDATE handover_events SET verified_at = verified_at - INTERVAL 25 HOUR WHERE booking_id = ? AND stage = ?', [bookingId, 'return']);
    assert.equal((await submit(owner, bookingId, { stage: 'return' })).body.error.code, 'CONDITION_STAGE_CLOSED');
    assert.equal((await reportRows(bookingId)).length, 1);
    assert.equal((await storedFiles(bookingId)).length, 1);
  });
});

describe('records stay intact and auditable', () => {
  test('a submitted report is never replaced; corrections are appended and visible in the history', async () => {
    const bookingId = await insertBooking();
    const first = (await submit(renter, bookingId, { notes: 'Original observation: no damage.' })).body.report;
    const filesBefore = await storedFiles(bookingId);

    const again = await submit(renter, bookingId, { notes: 'Trying to overwrite the original.', grade: 'excellent' });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'CONDITION_REPORT_EXISTS');
    assert.equal(again.body.error.reportId, first.id);
    assert.deepEqual(await storedFiles(bookingId), filesBefore, 'the refused upload left no file behind');

    // No route can edit or delete a report or a photo.
    for (const method of ['put', 'patch', 'delete']) {
      const url = `/api/bookings/${bookingId}/condition-reports/${first.id}`;
      assert.equal((await renter.agent[method](url).set('X-CSRF-Token', renter.csrf).send({ notes: 'changed' })).status, 404, method);
    }
    assert.equal((await renter.agent.delete(first.photos[0].url).set('X-CSRF-Token', renter.csrf)).status, 404);

    // The submitter appends a correction; the other party cannot.
    assert.equal((await amend(owner, bookingId, first.id)).body.error.code, 'CONDITION_REPORT_NOT_YOURS');
    const corrected = await amend(renter, bookingId, first.id, { note: 'Missed a scratch under the base plate.', files: [{ buffer: makePng({ seed: 7 }) }] });
    assert.equal(corrected.status, 201, JSON.stringify(corrected.body));
    const report = corrected.body.report;
    assert.equal(report.notes, 'Original observation: no damage.');
    assert.equal(report.conditionGrade, 'good');
    assert.deepEqual(report.photos.map((p) => p.sha256), first.photos.map((p) => p.sha256));
    assert.equal(report.amendments.length, 1);
    assert.equal(report.amendments[0].note, 'Missed a scratch under the base plate.');
    assert.equal(report.amendments[0].photos.length, 1);

    const [[row]] = await pool.query('SELECT notes, condition_grade, created_at FROM condition_reports WHERE id = ?', [first.id]);
    assert.deepEqual([row.notes, row.condition_grade, row.created_at.toISOString()], ['Original observation: no damage.', 'good', new Date(first.submittedAt).toISOString()]);
    const kinds = (await renter.agent.get(`/api/bookings/${bookingId}`)).body.booking.history.map((h) => h.kind);
    assert.deepEqual(kinds, ['condition_report', 'condition_amendment']);
  });

  test('photo references stay valid: repeated downloads return the same bytes, matching the recorded hash', async () => {
    const bookingId = await insertBooking();
    const original = makePng({ seed: 5, width: 40, height: 30 });
    const report = (await submit(owner, bookingId, { files: [{ buffer: original }] })).body.report;
    const [photo] = report.photos;
    assert.equal(photo.sha256, sha256(original));

    for (const viewer of [owner, renter, admin, owner]) {
      const res = await download(viewer, photo.url);
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'image/png');
      assert.equal(res.headers['x-content-sha256'], photo.sha256);
      assert.equal(sha256(res.body), photo.sha256);
    }
    // After a correction, and when listed again, the original reference is unchanged and still works.
    await amend(owner, bookingId, report.id, { files: [{ buffer: makePng({ seed: 6 }) }] });
    const listed = (await reports(renter, bookingId)).body.conditionReports.stages.pickup.reports.owner;
    assert.equal(listed.photos[0].url, photo.url);
    assert.equal(sha256((await download(renter, listed.photos[0].url)).body), photo.sha256);
  });

  test('two simultaneous submissions for the same stage keep exactly one report and no stray files', async () => {
    const bookingId = await insertBooking();
    const results = await Promise.all([
      submit(renter, bookingId, { notes: 'First of two simultaneous uploads.' }),
      submit(renter, bookingId, { notes: 'Second of two simultaneous uploads.' }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await reportRows(bookingId)).length, 1);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM condition_report_photos p JOIN condition_reports r ON r.id = p.report_id WHERE r.booking_id = ?', [bookingId]);
    assert.equal((await storedFiles(bookingId)).length, Number(n));
  });
});
