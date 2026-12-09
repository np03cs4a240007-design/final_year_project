// Equipment listings: creation, editing, status changes, public search and details.
//
// Rules enforced here (not in the browser):
// - The owner of a new listing is always the signed-in user.
// - Only the listing's owner, or an administrator, can change it. Administrator
//   changes to someone else's listing are written to admin_audit_logs.
// - New listings start as 'draft'; publishing requires at least one photo.
// - Only 'active' listings of non-suspended owners are public or bookable.
// - Listings are never deleted, and status changes never touch bookings.
import { pool } from '../db/pool.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';
import { publicUploadUrl } from '../utils/imageFiles.js';
import { LISTING_RATING_SQL, ratingFrom } from '../utils/ratings.js';
import { findConflicts, publicPeriods } from './availability.service.js';

// An owner's reputation: published 'owner' reviews across all of their listings.
export async function ownerRating(db, ownerId) {
  const [[row]] = await db.query(
    "SELECT AVG(rating) AS average, COUNT(*) AS count FROM reviews WHERE owner_id = ? AND subject = 'owner' AND status = 'published'",
    [ownerId],
  );
  return ratingFrom(row.average, row.count);
}

const UNAVAILABLE_HORIZON_DAYS = 366;

// Bookings that still need the owner's attention when a listing is paused.
const OPEN_BOOKING_STATUSES_SQL = "('pending', 'approved', 'active')";

export const COVER_IMAGE_SQL =`(SELECT i.file_path FROM equipment_images i
                           WHERE i.equipment_id = e.id ORDER BY i.sort_order, i.id LIMIT 1)`;

// API field name -> column. Only these columns can be written by create/update.
const LISTING_COLUMNS = {
  title: 'title',
  description: 'description',
  categoryId: 'category_id',
  condition: 'condition_grade',
  brand: 'brand',
  model: 'model',
  rentalRate: 'rental_rate',
  pricingUnit: 'pricing_unit',
  depositAmount: 'deposit_amount',
  minRentalDays: 'min_rental_days',
  maxRentalDays: 'max_rental_days',
  locationCity: 'location_city',
  locationArea: 'location_area',
  pickupInstructions: 'pickup_instructions',
  pickupAddress: 'pickup_address',
};

// ---------------------------------------------------------------- helpers

function fieldError(statusCode, code, field, message) {
  return new AppError(statusCode, code, message, [{ field, message }]);
}

function isAdmin(user) {
  return user?.role === 'admin';
}

export function bookability(status, ownerAccountStatus) {
  if (ownerAccountStatus !== 'active') return { allowed: false, reason: 'This listing is not available at the moment.' };
  switch (status) {
    case 'active': return { allowed: true, reason: null };
    case 'draft': return { allowed: false, reason: 'This listing has not been published yet.' };
    case 'inactive': return { allowed: false, reason: 'The owner has paused this listing.' };
    case 'suspended': return { allowed: false, reason: 'This listing has been suspended by an administrator.' };
    default: return { allowed: false, reason: 'This listing cannot be booked.' };
  }
}

async function assertActiveCategory(db, categoryId) {
  const [rows] = await db.query('SELECT id FROM categories WHERE id = ? AND is_active = 1', [categoryId]);
  if (rows.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', [
      { field: 'categoryId', message: 'Choose a category from the list.' },
    ]);
  }
}

async function replaceSpecifications(db, equipmentId, specifications) {
  await db.query('DELETE FROM equipment_specifications WHERE equipment_id = ?', [equipmentId]);
  for (const [index, spec] of specifications.entries()) {
    await db.query(
      'INSERT INTO equipment_specifications (equipment_id, spec_name, spec_value, sort_order) VALUES (?, ?, ?, ?)',
      [equipmentId, spec.name, spec.value, index],
    );
  }
}

async function writeAuditLog(db, adminId, action, equipmentId, reason, details) {
  await db.query(
    `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, reason, details)
     VALUES (?, ?, 'equipment', ?, ?, ?)`,
    [adminId, action, equipmentId, reason ?? null, JSON.stringify(details)],
  );
}

async function countOpenBookings(db, equipmentId) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS total FROM bookings WHERE equipment_id = ? AND status IN ${OPEN_BOOKING_STATUSES_SQL}`,
    [equipmentId],
  );
  return Number(rows[0].total);
}

// Loads and LOCKS a listing inside a transaction, then checks the user may change it.
// The row lock serialises status changes with future booking requests for the same item.
export async function lockListingForChange(conn, equipmentId, user) {
  const [rows] = await conn.query('SELECT * FROM equipment WHERE id = ? FOR UPDATE', [equipmentId]);
  if (rows.length === 0) throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist.');
  const listing = rows[0];
  if (!isAdmin(user) && listing.owner_id !== user.id) {
    throw new AppError(403, 'NOT_LISTING_OWNER', 'You can only manage your own listings.');
  }
  return listing;
}

// Shared transaction helper (commit/rollback and deadlock retry).
const inTransaction = withTransaction;

// ---------------------------------------------------------------- mapping

function mapCategory(row) {
  return { id: row.category_id, name: row.category_name, slug: row.category_slug };
}

// The public, approximate pickup point (centre of a ~1 km grid cell, derived by the database
// from the exact point). null when the owner has not set a pickup point.
export function approxLocation(row) {
  if (row.approx_latitude === null || row.approx_latitude === undefined) return null;
  return { latitude: Number(row.approx_latitude), longitude: Number(row.approx_longitude), precisionKm: APPROX_PRECISION_KM };
}

// The exact pickup point and address: only for the owner, administrators and the parties
// of a confirmed booking.
export function exactPickup(row) {
  return {
    point: row.pickup_latitude === null ? null : { latitude: Number(row.pickup_latitude), longitude: Number(row.pickup_longitude) },
    address: row.pickup_address ?? null,
  };
}

// Worst-case distance between the public point and the real one (half the cell diagonal).
export const APPROX_PRECISION_KM = 0.8;

export function mapSummary(row) {
  return {
    id: row.id,
    title: row.title,
    category: mapCategory(row),
    condition: row.condition_grade,
    rentalRate: row.rental_rate,
    pricingUnit: row.pricing_unit,
    depositAmount: row.deposit_amount,
    minRentalDays: row.min_rental_days,
    maxRentalDays: row.max_rental_days,
    location: { city: row.location_city, area: row.location_area },
    approxLocation: approxLocation(row),
    coverImage: row.cover_path ? { url: publicUploadUrl(row.cover_path) } : null,
    isDemoData: Boolean(row.is_demo_data),
    // Only when the query selected LISTING_RATING_SQL; computed from published reviews.
    rating: row.rating_count !== undefined ? ratingFrom(row.rating_average, row.rating_count) : undefined,
  };
}

// ---------------------------------------------------------------- details

// Full details of one listing. Public viewers see only active listings and never the
// pickup instructions; the owner and administrators see everything plus management data.
export async function getListingDetails(equipmentId, viewer, db = pool) {
  const [rows] = await db.query(
    `SELECT e.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
            u.account_status AS owner_account_status, u.created_at AS owner_since,
            p.full_name AS owner_name, p.city AS owner_city, ${LISTING_RATING_SQL}
       FROM equipment e
       JOIN categories c ON c.id = e.category_id
       JOIN users u ON u.id = e.owner_id
       JOIN user_profiles p ON p.user_id = e.owner_id
      WHERE e.id = ?`,
    [equipmentId],
  );
  const row = rows[0];
  const canManage = Boolean(row) && (isAdmin(viewer) || viewer?.id === row.owner_id);
  const isPublic = Boolean(row) && row.status === 'active' && row.owner_account_status === 'active';
  if (!row || (!isPublic && !canManage)) {
    throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist or is no longer available.');
  }

  // Upcoming periods when the item cannot be rented (same blocking rules as booking),
  // as [startAt, endAt) instants. Reasons and booking details are not exposed.
  const now = new Date();
  const horizon = new Date(now.getTime() + UNAVAILABLE_HORIZON_DAYS * 86_400_000);
  const [[images], [specs], unavailable] = await Promise.all([
    db.query('SELECT id, file_path, alt_text FROM equipment_images WHERE equipment_id = ? ORDER BY sort_order, id', [equipmentId]),
    db.query('SELECT spec_name, spec_value FROM equipment_specifications WHERE equipment_id = ? ORDER BY sort_order, id', [equipmentId]),
    findConflicts(db, equipmentId, now, horizon),
  ]);

  const details = {
    ...mapSummary({ ...row, cover_path: images[0]?.file_path }),
    description: row.description,
    brand: row.brand,
    model: row.model,
    images: images.map((image) => ({ id: image.id, url: publicUploadUrl(image.file_path), altText: image.alt_text })),
    specifications: specs.map((spec) => ({ name: spec.spec_name, value: spec.spec_value })),
    owner: {
      id: row.owner_id, fullName: row.owner_name, city: row.owner_city, memberSince: row.owner_since,
      // Renters' owner reviews across all of this owner's listings.
      rating: await ownerRating(db, row.owner_id),
    },
    unavailablePeriods: publicPeriods(unavailable),
    bookable: bookability(row.status, row.owner_account_status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    viewerCanManage: canManage,
  };

  if (canManage) {
    details.status = row.status;
    details.pickupInstructions = row.pickup_instructions;
    details.pickup = exactPickup(row);
    details.openBookingCount = await countOpenBookings(db, equipmentId);
  }
  return details;
}

// ---------------------------------------------------------------- create / update

export async function createListing(owner, data) {
  const equipmentId = await inTransaction(async (conn) => {
    await assertActiveCategory(conn, data.categoryId);
    const [result] = await conn.query(
      `INSERT INTO equipment
         (owner_id, category_id, title, description, brand, model, condition_grade,
          rental_rate, pricing_unit, deposit_amount, min_rental_days, max_rental_days,
          location_city, location_area, pickup_instructions, pickup_latitude, pickup_longitude, pickup_address, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
      [
        owner.id, data.categoryId, data.title, data.description, data.brand ?? null, data.model ?? null,
        data.condition, data.rentalRate, data.pricingUnit, data.depositAmount, data.minRentalDays,
        data.maxRentalDays, data.locationCity, data.locationArea ?? null, data.pickupInstructions ?? null,
        data.pickupLocation?.latitude ?? null, data.pickupLocation?.longitude ?? null, data.pickupAddress ?? null,
      ],
    );
    await replaceSpecifications(conn, result.insertId, data.specifications ?? []);
    return result.insertId;
  });
  return getListingDetails(equipmentId, owner);
}

export async function updateListing(user, equipmentId, changes) {
  await inTransaction(async (conn) => {
    const listing = await lockListingForChange(conn, equipmentId, user);

    if (changes.categoryId !== undefined) await assertActiveCategory(conn, changes.categoryId);

    const minDays = changes.minRentalDays ?? listing.min_rental_days;
    const maxDays = changes.maxRentalDays ?? listing.max_rental_days;
    if (maxDays < minDays) {
      throw fieldError(400, 'VALIDATION_ERROR', 'maxRentalDays', 'The maximum rental must be at least the minimum rental.');
    }

    const entries = Object.entries(changes).filter(([key]) => key in LISTING_COLUMNS);
    // The pickup point is one field in the API and two columns; null clears both.
    if (changes.pickupLocation !== undefined) {
      entries.push(['pickup_latitude', changes.pickupLocation?.latitude ?? null], ['pickup_longitude', changes.pickupLocation?.longitude ?? null]);
    }
    if (entries.length > 0) {
      // Column names come from the fixed LISTING_COLUMNS map (or the two fixed pickup columns
      // added above); values are parameterised.
      const assignments = entries.map(([key]) => `${LISTING_COLUMNS[key] ?? key} = ?`).join(', ');
      await conn.query(`UPDATE equipment SET ${assignments} WHERE id = ?`, [...entries.map(([, value]) => value ?? null), equipmentId]);
    }
    if (changes.specifications) await replaceSpecifications(conn, equipmentId, changes.specifications);

    if (isAdmin(user) && listing.owner_id !== user.id) {
      await writeAuditLog(conn, user.id, 'equipment.update', equipmentId, null, { fields: Object.keys(changes) });
    }
  });
  return getListingDetails(equipmentId, user);
}

// ---------------------------------------------------------------- status

export async function changeListingStatus(user, equipmentId, { status, reason }) {
  const openBookingCount = await inTransaction(async (conn) => {
    const listing = await lockListingForChange(conn, equipmentId, user);
    const actingAsAdmin = isAdmin(user) && listing.owner_id !== user.id;

    if (!isAdmin(user)) {
      if (status === 'suspended') throw new AppError(403, 'FORBIDDEN', 'Only administrators can suspend listings.');
      if (listing.status === 'suspended') {
        throw new AppError(409, 'LISTING_SUSPENDED', 'An administrator has suspended this listing, so its status cannot be changed. Contact EquipShare support.');
      }
    }
    if (actingAsAdmin && !reason) {
      throw fieldError(400, 'VALIDATION_ERROR', 'reason', 'Give a reason. It is recorded in the audit log.');
    }

    if (status === 'active' && listing.status !== 'active') {
      const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM equipment_images WHERE equipment_id = ?', [equipmentId]);
      if (Number(total) === 0) {
        throw new AppError(409, 'LISTING_INCOMPLETE', 'Add at least one photo before publishing this listing.');
      }
    }

    if (listing.status !== status) {
      // Only the listing row changes. Bookings are deliberately left untouched.
      await conn.query('UPDATE equipment SET status = ? WHERE id = ?', [status, equipmentId]);
      if (actingAsAdmin) {
        await writeAuditLog(conn, user.id, 'equipment.status_change', equipmentId, reason, { from: listing.status, to: status });
      }
    }
    return countOpenBookings(conn, equipmentId);
  });

  return { listing: await getListingDetails(equipmentId, user), openBookingCount };
}

// For the booking module: throws unless the listing can accept a booking request.
// Pass the transaction connection to check under the same row lock as the booking insert.
export async function assertBookable(equipmentId, db = pool) {
  const [rows] = await db.query(
    `SELECT e.status, u.account_status
       FROM equipment e JOIN users u ON u.id = e.owner_id
      WHERE e.id = ? FOR UPDATE`,
    [equipmentId],
  );
  if (rows.length === 0) throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist.');
  const result = bookability(rows[0].status, rows[0].account_status);
  if (!result.allowed) throw new AppError(409, 'LISTING_NOT_BOOKABLE', result.reason);
}

// ---------------------------------------------------------------- owner workspace

export async function listOwnerListings(ownerId, statusFilter) {
  const params = [ownerId];
  let statusClause = '';
  if (statusFilter) {
    statusClause = 'AND e.status = ?';
    params.push(statusFilter);
  }

  const [rows] = await pool.query(
    `SELECT e.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
            ${COVER_IMAGE_SQL} AS cover_path,
            (SELECT COUNT(*) FROM equipment_images i WHERE i.equipment_id = e.id) AS image_count,
            (SELECT COUNT(*) FROM bookings b
              WHERE b.equipment_id = e.id AND b.status IN ${OPEN_BOOKING_STATUSES_SQL}) AS open_booking_count
       FROM equipment e
       JOIN categories c ON c.id = e.category_id
      WHERE e.owner_id = ? ${statusClause}
      ORDER BY e.updated_at DESC, e.id DESC`,
    params,
  );
  const [countRows] = await pool.query('SELECT status, COUNT(*) AS total FROM equipment WHERE owner_id = ? GROUP BY status', [ownerId]);

  const counts = { draft: 0, active: 0, inactive: 0, suspended: 0, total: 0 };
  for (const row of countRows) {
    counts[row.status] = Number(row.total);
    counts.total += Number(row.total);
  }

  return {
    counts,
    items: rows.map((row) => ({
      ...mapSummary(row),
      status: row.status,
      imageCount: Number(row.image_count),
      openBookingCount: Number(row.open_booking_count),
      hasPickupPoint: row.pickup_latitude !== null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
  };
}

