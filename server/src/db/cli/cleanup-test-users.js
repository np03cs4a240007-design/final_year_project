// Removes accounts left behind by tests or manual smoke checks (reserved *.invalid test
// domains), together with their listings, bookings, history, audit rows and photo files.
// Usage: node src/db/cli/cleanup-test-users.js
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { pool } from '../pool.js';

const PATTERNS = ['%@auth-test.invalid', '%@equipment-test.invalid', '%@marketplace-test.invalid', '%@booking-test.invalid',
  '%@payment-test.invalid', '%@handover-test.invalid', '%@condition-test.invalid', '%@review-test.invalid', '%@admin-test.invalid', '%@audit-test.invalid', '%@deposit-test.invalid', '%@maps-test.invalid', '%@owner-test.invalid', '%@redesign-test.invalid'];

try {
  const where = PATTERNS.map(() => 'u.email LIKE ?').join(' OR ');
  const [listings] = await pool.query(`SELECT e.id FROM equipment e JOIN users u ON u.id = e.owner_id WHERE ${where}`, PATTERNS);
  const ids = listings.map((row) => row.id);
  // Bookings made BY test renters on any listing, plus all bookings on test listings.
  const [bookings] = await pool.query(
    `SELECT b.id FROM bookings b JOIN users u ON u.id = b.renter_id WHERE ${where}
     ${ids.length > 0 ? 'UNION SELECT id FROM bookings WHERE equipment_id IN (?)' : ''}`,
    ids.length > 0 ? [...PATTERNS, ids] : PATTERNS,
  );
  const bookingIds = bookings.map((row) => row.id);
  // Reports filed by, or about, test accounts (and about their bookings and listings).
  const reportWhere = PATTERNS.map(() => 'ru.email LIKE ? OR tu.email LIKE ?').join(' OR ');
  const reportParams = PATTERNS.flatMap((p) => [p, p]);
  const reportScope = `FROM user_reports r JOIN users ru ON ru.id = r.reporter_id LEFT JOIN users tu ON tu.id = r.reported_user_id WHERE ${reportWhere}`;
  await pool.query(`DELETE ev FROM report_events ev WHERE ev.report_id IN (SELECT id FROM (SELECT r.id ${reportScope}) x)`, reportParams);
  await pool.query(`DELETE r ${reportScope}`, reportParams);
  await pool.query(`DELETE r FROM handover_rejections r JOIN users u ON u.id = r.attempted_by WHERE ${where}`, PATTERNS);
  if (bookingIds.length > 0) {
    // Deposit claims can point at condition reports, so they go first.
    await pool.query('DELETE FROM deposit_refunds WHERE booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE FROM deposit_claims WHERE booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE ev FROM report_events ev JOIN user_reports r ON r.id = ev.report_id WHERE r.booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE FROM user_reports WHERE booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE m FROM review_moderation_events m JOIN reviews r ON r.id = m.review_id WHERE r.booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE FROM reviews WHERE booking_id IN (?)', [bookingIds]);
    // Condition evidence: rows first, then the private files of those bookings.
    await pool.query(`DELETE p FROM condition_report_photos p JOIN condition_reports r ON r.id = p.report_id
                       WHERE r.booking_id IN (?)`, [bookingIds]);
    await pool.query(`DELETE a FROM condition_report_amendments a JOIN condition_reports r ON r.id = a.report_id
                       WHERE r.booking_id IN (?)`, [bookingIds]);
    await pool.query('DELETE FROM condition_reports WHERE booking_id IN (?)', [bookingIds]);
    await Promise.all(bookingIds.map((id) => rm(path.join(env.privateUploadDir, 'condition-reports', String(id)), { recursive: true, force: true })));
    await pool.query('DELETE FROM handover_rejections WHERE booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE FROM handover_events WHERE booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE FROM handover_tokens WHERE booking_id IN (?)', [bookingIds]);
    await pool.query(
      'DELETE ev FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id WHERE r.booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE FROM payment_records WHERE booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE FROM booking_status_history WHERE booking_id IN (?)', [bookingIds]);
    await pool.query('DELETE FROM bookings WHERE id IN (?)', [bookingIds]);
  }
  if (ids.length > 0) {
    await pool.query('DELETE ev FROM report_events ev JOIN user_reports r ON r.id = ev.report_id WHERE r.equipment_id IN (?)', [ids]);
    await pool.query('DELETE FROM user_reports WHERE equipment_id IN (?)', [ids]);
    await pool.query('DELETE FROM equipment WHERE id IN (?)', [ids]);
    await Promise.all(ids.map((id) => rm(path.join(env.uploadDir, 'equipment', String(id)), { recursive: true, force: true })));
  }
  await pool.query(`DELETE l FROM admin_audit_logs l JOIN users u ON u.id = l.admin_id WHERE ${where}`, PATTERNS);
  const [result] = await pool.query(`DELETE u FROM users u WHERE ${where}`, PATTERNS);
  console.log(`Removed ${result.affectedRows} test account(s), ${ids.length} listing(s) and ${bookingIds.length} booking(s).`);
} finally {
  await pool.end();
}
