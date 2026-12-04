// Usage (development only):
//   npm run db:seed:catalogue                       add the sample catalogue (skips if present)
//   npm run db:seed:catalogue -- --replace --yes    first REMOVE EVERY LISTING, with all its
//                                                   bookings and records, then add the catalogue
//
// The catalogue (seeds/demo-catalogue.js) is 100 SAMPLE listings with photos from Wikimedia
// Commons (public domain / CC0; see seeds/catalogue-images/credits.json). Every account and
// listing created here is marked is_demo_data = 1 and labelled "Demo" in the app. Photos go
// through the same checks as an owner's upload (type, structure, metadata stripped).
// Take a database backup before using --replace.
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { env } from '../../config/env.js';
import { pool } from '../pool.js';
import { CATALOGUE, CATALOGUE_OWNERS } from '../seeds/demo-catalogue.js';
import { DEMO_PASSWORD } from '../seeds/dev-seed.js';
import { addListingImages } from '../../services/equipmentImage.service.js';
import { deleteImageFile } from '../../utils/imageFiles.js';
import { deletePrivateFile } from '../../utils/privateFiles.js';

const IMAGES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../seeds/catalogue-images');
const args = new Set(process.argv.slice(2));

if (env.isProduction) {
  console.error('Refusing to change listings or insert sample data when NODE_ENV=production.');
  process.exit(1);
}
if (args.has('--replace') && !args.has('--yes')) {
  console.error('--replace removes EVERY listing with all its bookings, payment records, condition reports and reviews.');
  console.error('Back up the database first, then run again with --replace --yes.');
  process.exit(1);
}

// Removes every listing and everything that depends on it, children first (no FK checks are
// disabled). Problem reports about people and the admin audit log are kept.
async function removeAllListings(conn) {
  const [photos] = await conn.query('SELECT storage_key FROM condition_report_photos');
  const [images] = await conn.query('SELECT file_path FROM equipment_images');
  const steps = [
    'DELETE FROM review_moderation_events',
    'DELETE FROM reviews',
    'DELETE ev FROM report_events ev JOIN user_reports r ON r.id = ev.report_id WHERE r.booking_id IS NOT NULL OR r.equipment_id IS NOT NULL',
    'DELETE FROM user_reports WHERE booking_id IS NOT NULL OR equipment_id IS NOT NULL',
    'DELETE FROM deposit_claims',
    'DELETE FROM deposit_refunds',
    'DELETE FROM payment_events',
    'DELETE FROM payment_records',
    'DELETE FROM condition_report_photos',
    'DELETE FROM condition_report_amendments',
    'DELETE FROM condition_reports',
    'DELETE FROM handover_events',
    'DELETE FROM handover_rejections',
    'DELETE FROM handover_tokens',
    'DELETE FROM booking_status_history',
    'DELETE FROM bookings',
    'DELETE FROM equipment_blocked_dates',
    'DELETE FROM equipment_specifications',
    'DELETE FROM equipment_images',
    'DELETE FROM equipment',
  ];
  const counts = {};
  for (const sql of steps) {
    const [result] = await conn.query(sql);
    counts[sql.match(/FROM (\w+)/)[1]] = result.affectedRows;
  }
  return { counts, photoKeys: photos.map((p) => p.storage_key), imagePaths: images.map((i) => i.file_path) };
}

// A sample pickup point a few hundred metres from the owner's neighbourhood centre, the same
// for the same listing every time (so re-seeding gives the same map).
function samplePoint([latitude, longitude], seed) {
  const angle = (seed * 137.508) % 360;
  const distance = 0.0015 + ((seed * 7919) % 25) / 10000; // ~170 m to ~440 m
  return [
    Math.round((latitude + distance * Math.cos((angle * Math.PI) / 180)) * 1e6) / 1e6,
    Math.round((longitude + distance * Math.sin((angle * Math.PI) / 180)) * 1e6) / 1e6,
  ];
}

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000);

try {
  const [[{ existing }]] = await pool.query('SELECT COUNT(*) AS existing FROM equipment');
  if (existing > 0 && !args.has('--replace')) {
    console.log(`There are already ${existing} listings. Use --replace --yes to remove them and load the catalogue.`);
    process.exit(0);
  }

  const conn = await pool.getConnection();
  let removed = null;
  let created = 0;
  try {
    await conn.beginTransaction();
    if (args.has('--replace')) removed = await removeAllListings(conn);

    // Sample owner accounts (created once; reused on later runs).
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const ownerIds = {};
    for (const owner of CATALOGUE_OWNERS) {
      const email = `${owner.key}.owner@equipshare.test`;
      const [[found]] = await conn.query('SELECT id FROM users WHERE email = ?', [email]);
      if (found) { ownerIds[owner.key] = found.id; continue; }
      const [user] = await conn.query("INSERT INTO users (email, password_hash, role, is_demo_data) VALUES (?, ?, 'owner', 1)", [email, passwordHash]);
      await conn.query('INSERT INTO user_profiles (user_id, full_name, city) VALUES (?, ?, ?)', [user.insertId, owner.fullName, owner.city]);
      ownerIds[owner.key] = user.insertId;
    }

    const [categoryRows] = await conn.query('SELECT id, slug FROM categories');
    const categoryIds = Object.fromEntries(categoryRows.map((row) => [row.slug, row.id]));
    for (const [categoryIndex, [slug, items]] of Object.entries(CATALOGUE).entries()) {
      if (!categoryIds[slug]) throw new Error(`Category "${slug}" does not exist.`);
      for (const [itemIndex, [key, title, brand, model, condition, rate, deposit, minDays, maxDays, description, specs]] of items.entries()) {
        // Dates interleave the categories, so the newest listings are a mix of all of them;
        // items without a photo are listed earliest.
        const hasPhoto = existsSync(path.join(IMAGES, `${key}.jpg`));
        const listedAt = daysAgo(itemIndex * 3 + categoryIndex * 0.5 + 0.1 + (hasPhoto ? 0 : 60));
        const owner = CATALOGUE_OWNERS[created % CATALOGUE_OWNERS.length];
        const [latitude, longitude] = samplePoint(owner.point, created + 1);
        const [result] = await conn.query(
          `INSERT INTO equipment
             (owner_id, category_id, title, description, brand, model, condition_grade, rental_rate, deposit_amount,
              min_rental_days, max_rental_days, location_city, location_area, pickup_instructions,
              pickup_latitude, pickup_longitude, pickup_address, status, is_demo_data, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
          [ownerIds[owner.key], categoryIds[slug], title, description, brand, model, condition, rate, deposit, minDays, maxDays,
            owner.city, owner.area, 'Sample listing: message the owner after your booking is confirmed to agree a pickup time.',
            latitude, longitude, `Sample pickup point (demo data): ${owner.area}, ${owner.city}`,
            listedAt, listedAt],
        );
        for (const [order, [name, value]] of specs.entries()) {
          await conn.query('INSERT INTO equipment_specifications (equipment_id, spec_name, spec_value, sort_order) VALUES (?, ?, ?, ?)',
            [result.insertId, name, value, order]);
        }
        created += 1;
      }
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  // Files of removed records are deleted only after the database change committed.
  if (removed) {
    await Promise.all(removed.photoKeys.map((key) => deletePrivateFile(key).catch(() => {})));
    // Only the files of the removed rows: the upload folder may be shared with another database.
    await Promise.all(removed.imagePaths.map((relativePath) => deleteImageFile(relativePath).catch(() => {})));
    console.log(`Removed: ${Object.entries(removed.counts).filter(([, n]) => n > 0).map(([t, n]) => `${n} ${t}`).join(', ') || 'nothing'}.`);
  }

  // Photos, through the same checks as an owner's upload.
  let withPhoto = 0;
  const [listings] = await pool.query('SELECT e.id, e.title, e.owner_id FROM equipment e WHERE e.is_demo_data = 1');
  const idByTitle = Object.fromEntries(listings.map((l) => [l.title, l]));
  const missing = [];
  const rejected = [];
  for (const items of Object.values(CATALOGUE)) {
    for (const [key, title] of items) {
      const file = path.join(IMAGES, `${key}.jpg`);
      const listing = idByTitle[title];
      if (!listing) continue;
      if (!existsSync(file)) { missing.push(key); continue; }
      try {
        await addListingImages({ id: listing.owner_id, role: 'owner' }, listing.id, [{ buffer: await readFile(file), originalname: `${key}.jpg` }]);
        withPhoto += 1;
      } catch (error) {
        // A photo that fails the upload checks is reported; the listing stays without a photo.
        rejected.push(`${key} (${error.message})`);
      }
    }
  }
  console.log(`Added the sample catalogue: ${created} listings from ${CATALOGUE_OWNERS.length} demo owners, ${withPhoto} with a photo.`);
  if (missing.length) console.log(`No photo file for: ${missing.join(', ')}`);
  if (rejected.length) console.log(`Photos that failed the upload checks: ${rejected.join('; ')}`);
  console.log(`Demo owner accounts: o1.owner@equipshare.test … o${CATALOGUE_OWNERS.length}.owner@equipshare.test (password: ${DEMO_PASSWORD})`);
} catch (error) {
  console.error(`Catalogue seeding failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
