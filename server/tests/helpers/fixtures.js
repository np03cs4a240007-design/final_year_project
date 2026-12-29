// Shared test helpers (not a test file: node --test only runs *.test.js here).
import { deflateSync } from 'node:zlib';
import { crc32 } from '../../src/utils/imageInspect.js';
import { deletePrivateFile } from '../../src/utils/privateFiles.js';

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

// A small, real RGB PNG.
export function testPng(seed = 1) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(8, 0);
  header.writeUInt32BE(6, 4);
  header[8] = 8;
  header[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 6 }, (_, y) => Buffer.concat([Buffer.from([0]), Buffer.alloc(24, (seed * 40 + y * 20) % 256)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// The owner's after-return condition report: the inspection required before a deposit refund.
export function inspect(actor, bookingId, { grade = 'good', notes = 'Returned complete and working; no new marks.', stage = 'return' } = {}) {
  return actor.agent.post(`/api/bookings/${bookingId}/condition-reports`).set('X-CSRF-Token', actor.csrf)
    .field('stage', stage).field('conditionGrade', grade).field('notes', notes)
    .attach('photos', testPng(), { filename: 'inspection.png', contentType: 'image/png' });
}

// Removes condition reports (and their private files) and deposit claims/refunds for the
// given listings, so the bookings can be deleted afterwards.
export async function deleteDepositAndConditionData(pool, listingIds) {
  if (listingIds.length === 0) return;
  const byBooking = (table) => `DELETE x FROM ${table} x JOIN bookings b ON b.id = x.booking_id WHERE b.equipment_id IN (?)`;
  await pool.query(byBooking('deposit_refunds'), [listingIds]);
  await pool.query(byBooking('deposit_claims'), [listingIds]);
  const [photos] = await pool.query(
    `SELECT p.storage_key FROM condition_report_photos p JOIN condition_reports r ON r.id = p.report_id
       JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`, [listingIds]);
  await Promise.all(photos.map((photo) => deletePrivateFile(photo.storage_key)));
  const byReport = (table) => `DELETE x FROM ${table} x JOIN condition_reports r ON r.id = x.report_id
                                 JOIN bookings b ON b.id = r.booking_id WHERE b.equipment_id IN (?)`;
  await pool.query(byReport('condition_report_photos'), [listingIds]);
  await pool.query(byReport('condition_report_amendments'), [listingIds]);
  await pool.query(byBooking('condition_reports'), [listingIds]);
}

// Test files run in parallel, so two files' cleanup DELETEs can occasionally deadlock on shared
// tables. Cleanup is idempotent, so it is simply run again (MySQL already rolled back the loser).
export async function retryOnDeadlock(work, attempts = 3) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (error.code !== 'ER_LOCK_DEADLOCK' || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}
