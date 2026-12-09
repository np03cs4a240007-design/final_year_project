// Public marketplace: search and per-listing availability checks.
//
// Safety rules:
// - Only 'active' listings of non-suspended owners are ever returned.
// - Every user-supplied value is a bound parameter. Keyword terms are also LIKE-escaped
//   so % and _ are matched literally. Column names and ORDER BY clauses come from fixed maps.
// - Owner information is limited to the display name and city. Locations are the city, area
//   and the APPROXIMATE pickup point; the exact point and address are never returned here.
// - "Available" is only reported for a specific period that was actually checked.
import { pool } from '../db/pool.js';
import { AppError } from '../utils/AppError.js';
import { addDays, chargedDays, inclusiveDays, nepalMidnightUtc } from '../utils/dates.js';
import { rentalQuote } from '../utils/money.js';
import { DEFAULT_RADIUS_KM } from '../validation/equipment.schemas.js';
import { LISTING_RATING_SQL } from '../utils/ratings.js';
import { blockingBookingSql, findConflicts, publicPeriods } from './availability.service.js';
import { COVER_IMAGE_SQL, bookability, mapSummary } from './equipment.service.js';

export const MAX_SEARCH_TERMS = 6;

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

// True when the listing has an owner block on any of the chosen Nepal days, or a blocking
// booking overlapping the half-open period [from 00:00, to + 1 day 00:00) Nepal time.
// Same rules as availability.service.js findConflicts, written as SQL for many rows at once.
const CONFLICT_SQL = `(EXISTS (SELECT 1 FROM equipment_blocked_dates bd
                                WHERE bd.equipment_id = e.id AND bd.start_date <= ? AND bd.end_date >= ?)
                       OR EXISTS (SELECT 1 FROM bookings bk
                                   WHERE bk.equipment_id = e.id AND ${blockingBookingSql('bk')}
                                     AND bk.start_at < ? AND bk.end_at > ?))`;

function periodAvailability(row, hasConflict, rentalDays) {
  if (hasConflict) return { status: 'unavailable', reason: 'Booked or blocked on some of these dates.' };
  if (rentalDays < row.min_rental_days) return { status: 'unavailable', reason: `Minimum rental is ${row.min_rental_days} days.` };
  if (rentalDays > row.max_rental_days) return { status: 'unavailable', reason: `Maximum rental is ${row.max_rental_days} days.` };
  return { status: 'available', reason: null };
}

// Nearby search works on the PUBLIC approximate point (approx_latitude / approx_longitude),
// never the exact pickup point, so distances cannot be used to work out where the owner is.
// The searcher's point is rounded to about 100 m and is never stored or logged.
const KM_PER_DEGREE_LATITUDE = 111.32;
export const MAP_RESULT_LIMIT = 200;

function roundCoordinate(value) {
  return Math.round(value * 1000) / 1000;
}

// SQL for the distance in kilometres from the searcher's point; parameters: longitude, latitude.
const DISTANCE_SQL = 'ST_Distance_Sphere(POINT(e.approx_longitude, e.approx_latitude), POINT(?, ?)) / 1000';

// Turns the validated query into SQL pieces shared by the list and the map.
function buildSearch(query) {
  const terms = query.q ? query.q.split(' ').slice(0, MAX_SEARCH_TERMS) : [];
  const origin = query.lat !== undefined && query.lng !== undefined
    ? { latitude: roundCoordinate(query.lat), longitude: roundCoordinate(query.lng), radiusKm: query.radiusKm ?? DEFAULT_RADIUS_KM }
    : null;
  // A search around a chosen point lists the nearest first unless another order is asked for.
  const sort = query.sort ?? (origin ? 'distance' : terms.length > 0 ? 'relevance' : 'newest');
  const effectiveSort = sort === 'relevance' && terms.length === 0 ? 'newest' : sort;

  const where = ["e.status = 'active'", "u.account_status = 'active'"];
  const whereParams = [];

  // Every term must appear somewhere (title, description, brand or model).
  for (const term of terms) {
    const pattern = `%${escapeLike(term)}%`;
    where.push('(e.title LIKE ? OR e.description LIKE ? OR e.brand LIKE ? OR e.model LIKE ?)');
    whereParams.push(pattern, pattern, pattern, pattern);
  }
  if (query.category) {
    where.push('c.slug = ?');
    whereParams.push(query.category);
  }
  if (query.city) {
    where.push('(e.location_city LIKE ? OR e.location_area LIKE ?)');
    const pattern = `%${escapeLike(query.city)}%`;
    whereParams.push(pattern, pattern);
  }
  if (query.condition?.length) {
    where.push(`e.condition_grade IN (${query.condition.map(() => '?').join(', ')})`);
    whereParams.push(...query.condition);
  }
  if (query.minRate) {
    where.push('e.rental_rate >= ?');
    whereParams.push(query.minRate);
  }
  if (query.maxRate) {
    where.push('e.rental_rate <= ?');
    whereParams.push(query.maxRate);
  }

  const hasDates = Boolean(query.from && query.to);
  const rentalDays = hasDates ? inclusiveDays(query.from, query.to) : null;
  const conflictParams = hasDates ? [query.to, query.from, nepalMidnightUtc(addDays(query.to, 1)), nepalMidnightUtc(query.from)] : [];
  if (query.available) {
    where.push(`NOT ${CONFLICT_SQL}`, 'e.min_rental_days <= ?', 'e.max_rental_days >= ?');
    whereParams.push(...conflictParams, rentalDays, rentalDays);
  }

  if (origin) {
    // A bounding box first (uses idx_equipment_status_approx), then the exact sphere distance.
    const latitudeSpan = origin.radiusKm / KM_PER_DEGREE_LATITUDE;
    const longitudeSpan = origin.radiusKm / (KM_PER_DEGREE_LATITUDE * Math.max(Math.cos((origin.latitude * Math.PI) / 180), 0.01));
    where.push('e.approx_latitude BETWEEN ? AND ?', 'e.approx_longitude BETWEEN ? AND ?', `${DISTANCE_SQL} <= ?`);
    whereParams.push(
      origin.latitude - latitudeSpan, origin.latitude + latitudeSpan,
      origin.longitude - longitudeSpan, origin.longitude + longitudeSpan,
      origin.longitude, origin.latitude, origin.radiusKm,
    );
  }

  // Extra SELECT expressions; their parameters must stay in the same order as in the SQL.
  const selectSql = [];
  const selectParams = [];
  if (hasDates) {
    selectSql.push(`${CONFLICT_SQL} AS has_conflict`);
    selectParams.push(...conflictParams);
  }
  if (origin) {
    selectSql.push(`${DISTANCE_SQL} AS distance_km`);
    selectParams.push(origin.longitude, origin.latitude);
  }
  if (effectiveSort === 'relevance') {
    // Relevance = how many terms appear in the title, then the FULLTEXT score over
    // title + description (uses ft_equipment_search), then newest first.
    selectSql.push(`(${terms.map(() => '(e.title LIKE ?)').join(' + ')}) AS title_hits`);
    selectParams.push(...terms.map((term) => `%${escapeLike(term)}%`));
    selectSql.push('MATCH(e.title, e.description) AGAINST (? IN NATURAL LANGUAGE MODE) AS text_score');
    selectParams.push(terms.join(' '));
  }

  const orderBy = {
    relevance: 'title_hits DESC, text_score DESC, e.created_at DESC, e.id DESC',
    newest: 'e.created_at DESC, e.id DESC',
    price_asc: 'e.rental_rate ASC, e.id DESC',
    price_desc: 'e.rental_rate DESC, e.id DESC',
    distance: 'distance_km ASC, e.id DESC',
  }[effectiveSort];

  return {
    terms, origin, effectiveSort, hasDates, rentalDays, where, whereParams, selectSql, selectParams,
    orderSql: `${hasDates ? 'has_conflict ASC, ' : ''}${orderBy}`,
  };
}

const SEARCH_FROM_SQL = `FROM equipment e
                   JOIN categories c ON c.id = e.category_id
                   JOIN users u ON u.id = e.owner_id
                   JOIN user_profiles p ON p.user_id = e.owner_id`;

const SUMMARY_SELECT_SQL = `SELECT e.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
            p.full_name AS owner_name, p.city AS owner_city,
            (SELECT COUNT(*) FROM equipment_images i WHERE i.equipment_id = e.id) AS image_count,
            ${COVER_IMAGE_SQL} AS cover_path, ${LISTING_RATING_SQL}`;

// One search result. Only public fields: the exact pickup point and address never leave here.
function mapResult(row, search) {
  return {
    ...mapSummary(row),
    owner: { id: row.owner_id, fullName: row.owner_name, city: row.owner_city },
    imageCount: Number(row.image_count),
    // Distance between the searcher's point and the listing's approximate point.
    distanceKm: search.origin ? Math.round(Number(row.distance_km) * 10) / 10 : null,
    availability: search.hasDates
      ? periodAvailability(row, Boolean(row.has_conflict), search.rentalDays)
      : { status: 'unknown', reason: null },
  };
}

// The filters as the server understood them (trimmed, normalised, defaults applied).
function appliedFilters(query, search) {
  return {
    q: query.q ?? null,
    category: query.category ?? null,
    city: query.city ?? null,
    condition: query.condition ?? [],
    minRate: query.minRate ?? null,
    maxRate: query.maxRate ?? null,
    from: query.from ?? null,
    to: query.to ?? null,
    available: query.available ?? false,
    near: search.origin,
    sort: search.effectiveSort,
  };
}

export async function searchListings(query) {
  const search = buildSearch(query);
  const whereSql = `WHERE ${search.where.join(' AND ')}`;

  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${SEARCH_FROM_SQL} ${whereSql}`, search.whereParams);
  const [rows] = await pool.query(
    `${SUMMARY_SELECT_SQL} ${search.selectSql.map((sql) => `, ${sql}`).join('')}
       ${SEARCH_FROM_SQL} ${whereSql}
      ORDER BY ${search.orderSql}
      LIMIT ? OFFSET ?`,
    [...search.selectParams, ...search.whereParams, query.pageSize, (query.page - 1) * query.pageSize],
  );

  const totalCount = Number(total);
  return {
    items: rows.map((row) => mapResult(row, search)),
    page: query.page,
    pageSize: query.pageSize,
    total: totalCount,
    totalPages: Math.max(1, Math.ceil(totalCount / query.pageSize)),
    filters: appliedFilters(query, search),
  };
}

// GET /equipment/map: the same filters, as map markers. Only listings with a pickup point can
// be shown; withoutLocation counts the matching listings that have none, so the page can say
// that the list view has more. At most MAP_RESULT_LIMIT markers (nearest or newest first).
export async function mapListings(query) {
  const search = buildSearch(query);
  const whereSql = `WHERE ${search.where.join(' AND ')}`;
  const located = `${whereSql} AND e.approx_latitude IS NOT NULL`;

  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${SEARCH_FROM_SQL} ${located}`, search.whereParams);
  // Matching listings without a pickup point (the distance filter would drop them, so they
  // are counted with the same filters minus the point).
  const unlocated = search.origin ? buildSearch({ ...query, lat: undefined, lng: undefined, radiusKm: undefined, sort: undefined }) : search;
  const [[{ n: withoutLocation }]] = await pool.query(
    `SELECT COUNT(*) AS n ${SEARCH_FROM_SQL} WHERE ${unlocated.where.join(' AND ')} AND e.approx_latitude IS NULL`, unlocated.whereParams);
  const [rows] = await pool.query(
    `${SUMMARY_SELECT_SQL} ${search.selectSql.map((sql) => `, ${sql}`).join('')}
       ${SEARCH_FROM_SQL} ${located}
      ORDER BY ${search.orderSql}
      LIMIT ?`,
    [...search.selectParams, ...search.whereParams, MAP_RESULT_LIMIT],
  );

  return {
    items: rows.map((row) => mapResult(row, search)),
    total: Number(total),
    truncated: Number(total) > rows.length,
    limit: MAP_RESULT_LIMIT,
    withoutLocation: Number(withoutLocation),
    filters: appliedFilters(query, search),
  };
}

// Is this listing free for [from, to], and what would it cost? Used by the details page
// before a booking request; the booking module repeats the check inside its transaction.
export async function checkListingAvailability(equipmentId, { startAt, endAt }, viewer) {
  const [rows] = await pool.query(
    `SELECT e.id, e.owner_id, e.status, e.rental_rate, e.pricing_unit, e.deposit_amount,
            e.min_rental_days, e.max_rental_days, u.account_status AS owner_account_status
       FROM equipment e JOIN users u ON u.id = e.owner_id
      WHERE e.id = ?`,
    [equipmentId],
  );
  const row = rows[0];
  const canManage = Boolean(row) && (viewer?.role === 'admin' || viewer?.id === row.owner_id);
  const listingBookability = row ? bookability(row.status, row.owner_account_status) : null;
  if (!row || (!listingBookability.allowed && !canManage)) {
    throw new AppError(404, 'LISTING_NOT_FOUND', 'This listing does not exist or is no longer available.');
  }

  const conflicts = await findConflicts(pool, equipmentId, startAt, endAt);

  const rentalDays = chargedDays(startAt, endAt);
  const reasons = [];
  if (!listingBookability.allowed) reasons.push(listingBookability.reason);
  if (viewer && viewer.id === row.owner_id) reasons.push('You cannot book your own equipment.');
  if (conflicts.length > 0) reasons.push('Part of this period is already booked or blocked by the owner.');
  if (rentalDays < row.min_rental_days) reasons.push(`The minimum rental for this item is ${row.min_rental_days} day${row.min_rental_days === 1 ? '' : 's'}.`);
  if (rentalDays > row.max_rental_days) reasons.push(`The maximum rental for this item is ${row.max_rental_days} days.`);

  return {
    startAt: startAt.toISOString(),
    endAt: endAt.toISOString(),
    durationMinutes: Math.round((endAt - startAt) / 60_000),
    available: reasons.length === 0,
    reasons,
    // Overlapping periods, without owner notes or booking details.
    conflicts: publicPeriods(conflicts),
    quote: rentalQuote(
      { rentalRate: row.rental_rate, depositAmount: row.deposit_amount, pricingUnit: row.pricing_unit },
      rentalDays,
    ),
    checkedAt: new Date().toISOString(),
  };
}
