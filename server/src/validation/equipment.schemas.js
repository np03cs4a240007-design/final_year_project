// Request schemas for equipment listings. All object schemas are strict, so fields such as
// ownerId, status or isDemoData can never be set through create/update.
import { z } from 'zod';
import { inclusiveDays, isValidDateString, todayInNepal } from '../utils/dates.js';
import { optionalText } from './fields.js';

export const CONDITIONS = ['new', 'excellent', 'good', 'fair'];
export const PRICING_UNITS = ['day'];
export const MAX_SPECIFICATIONS = 15;

const MONEY_PATTERN = /^\d{1,8}(\.\d{1,2})?$/;

// Accepts 1500, "1500" or "1500.50"; returns a normalised "1500.00" string so amounts
// never pass through floating-point arithmetic on their way into DECIMAL columns.
function money(label, { min, minMessage, max, maxMessage }) {
  return z
    .preprocess(
      (value) => (typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : value),
      z
        .string({ required_error: `Enter the ${label}.`, invalid_type_error: `Enter the ${label}.` })
        .min(1, `Enter the ${label}.`)
        .regex(MONEY_PATTERN, `Enter the ${label} in rupees with at most 2 decimal places, e.g. 1500 or 1500.50.`)
        .refine((value) => Number(value) >= min, minMessage)
        .refine((value) => Number(value) <= max, maxMessage),
    )
    .transform((value) => Number(value).toFixed(2));
}

function requiredText(label, min, max, example = '') {
  return z
    .string({ required_error: `Enter ${label}.`, invalid_type_error: `Enter ${label}.` })
    .trim()
    .min(min, `Use at least ${min} characters${example}.`)
    .max(max, `Use at most ${max} characters.`);
}

function rentalDays(label) {
  return z.coerce
    .number({ invalid_type_error: `Enter the ${label} in days.` })
    .int(`Enter the ${label} as a whole number of days.`)
    .min(1, `The ${label} must be at least 1 day.`)
    .max(365, `The ${label} can be at most 365 days.`);
}

// EquipShare serves Nepal. Pickup points must fall inside this box (Nepal with a small margin);
// a point outside it is almost always a typing mistake, such as latitude and longitude swapped.
export const SERVICE_AREA = Object.freeze({ minLatitude: 26.3, maxLatitude: 30.5, minLongitude: 80.0, maxLongitude: 88.3 });

export function insideServiceArea(latitude, longitude) {
  return latitude >= SERVICE_AREA.minLatitude && latitude <= SERVICE_AREA.maxLatitude
    && longitude >= SERVICE_AREA.minLongitude && longitude <= SERVICE_AREA.maxLongitude;
}

// A decimal-degree coordinate from a number or numeric string, rounded to 6 decimal places
// (about 10 cm), which is what the DECIMAL(9, 6) columns store.
function coordinate(label, min, max) {
  return z
    .preprocess(
      (value) => (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value),
      z.number({ required_error: `Enter the ${label}.`, invalid_type_error: `Enter the ${label} as a number, e.g. 27.6727.` })
        .finite(`Enter the ${label} as a number.`)
        .min(min, `The ${label} must be between ${min} and ${max}.`)
        .max(max, `The ${label} must be between ${min} and ${max}.`),
    )
    .transform((value) => Math.round(value * 1e6) / 1e6);
}

const pickupPoint = z
  .object({ latitude: coordinate('latitude', -90, 90), longitude: coordinate('longitude', -180, 180) }, {
    invalid_type_error: 'Choose the pickup point on the map, or enter its latitude and longitude.',
  })
  .strict()
  .superRefine((point, ctx) => {
    if (!insideServiceArea(point.latitude, point.longitude)) {
      ctx.addIssue({ code: 'custom', path: ['latitude'], message: 'This point is outside Nepal. Check the latitude and longitude (they may be swapped).' });
    }
  });

const specification = z
  .object({
    name: z.string({ required_error: 'Enter a name.' }).trim().min(1, 'Enter a name.').max(80, 'Use at most 80 characters.'),
    value: z.string({ required_error: 'Enter a value.' }).trim().min(1, 'Enter a value.').max(255, 'Use at most 255 characters.'),
  })
  .strict();

const listingShape = {
  title: requiredText('a title', 5, 150, ', e.g. "Bosch impact drill"'),
  description: requiredText('a description', 20, 5000, ' so renters know what is included'),
  categoryId: z.coerce
    .number({ required_error: 'Choose a category.', invalid_type_error: 'Choose a category.' })
    .int('Choose a category.')
    .positive('Choose a category.'),
  condition: z.enum(CONDITIONS, { errorMap: () => ({ message: 'Choose the condition of the equipment.' }) }),
  brand: optionalText(80),
  model: optionalText(80),
  rentalRate: money('rental price', {
    min: 0.01, minMessage: 'The rental price must be more than Rs. 0.',
    max: 1_000_000, maxMessage: 'The rental price can be at most Rs. 10,00,000 per day.',
  }),
  pricingUnit: z.enum(PRICING_UNITS, { errorMap: () => ({ message: 'Rental prices are charged per day.' }) }).default('day'),
  depositAmount: money('security deposit', {
    min: 0, minMessage: 'The deposit cannot be negative.',
    max: 10_000_000, maxMessage: 'The deposit can be at most Rs. 1,00,00,000.',
  }),
  minRentalDays: rentalDays('minimum rental').default(1),
  maxRentalDays: rentalDays('maximum rental').default(30),
  locationCity: requiredText('the city', 2, 80),
  locationArea: optionalText(120),
  pickupInstructions: optionalText(1000),
  // Exact pickup point and address: private until a booking is confirmed. null removes them.
  pickupLocation: pickupPoint.nullable().optional(),
  pickupAddress: optionalText(255),
  specifications: z
    .array(specification)
    .max(MAX_SPECIFICATIONS, `Add at most ${MAX_SPECIFICATIONS} specifications.`)
    .refine(
      (specs) => new Set(specs.map((spec) => spec.name.toLowerCase())).size === specs.length,
      'Each specification name can only be used once.',
    )
    .optional(),
};

export const createListingSchema = z
  .object(listingShape)
  .strict()
  .superRefine((listing, ctx) => {
    if (listing.maxRentalDays < listing.minRentalDays) {
      ctx.addIssue({ code: 'custom', path: ['maxRentalDays'], message: 'The maximum rental must be at least the minimum rental.' });
    }
  });

// Same rules, every field optional. The min/max day check needs the stored values,
// so the service performs it after merging.
export const updateListingSchema = z
  .object(listingShape)
  .partial()
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, { message: 'Change at least one field before saving.' });

export const listingStatusSchema = z
  .object({
    status: z.enum(['active', 'inactive', 'suspended'], {
      errorMap: () => ({ message: 'Choose active, inactive or suspended.' }),
    }),
    reason: optionalText(500),
  })
  .strict();

// --- Public search and availability (query strings) ---
// Query values arrive as strings (or arrays when a key is repeated). Each is validated,
// trimmed and normalised; anything malformed is a 400 with a field-level message.

const emptyToUndefined = (value) => (value === '' ? undefined : value);
const optionalQuery = (schema) => z.preprocess(emptyToUndefined, schema.optional());
const singleValue = { invalid_type_error: 'Give this filter only once.' };

const queryMoney = z
  .string(singleValue)
  .trim()
  .regex(MONEY_PATTERN, 'Enter an amount in rupees, e.g. 1500.')
  .refine((value) => Number(value) <= 10_000_000, 'Enter a smaller amount.');

const queryDate = z.string(singleValue).refine(isValidDateString, 'Use a real date in YYYY-MM-DD format.');

export const SEARCH_SORTS = ['relevance', 'newest', 'price_asc', 'price_desc', 'distance'];
export const MAX_RADIUS_KM = 100;
export const DEFAULT_RADIUS_KM = 10;
export const MAX_RENTAL_PERIOD_DAYS = 365;

// Shared date-range rules: both or neither, not in the past (Nepal time), end >= start, bounded length.
function checkPeriod(period, ctx, { required }) {
  if (!period.from && !period.to) {
    if (required) ctx.addIssue({ code: 'custom', path: ['from'], message: 'Choose the dates you want to rent for.' });
    return;
  }
  if (!period.from || !period.to) {
    ctx.addIssue({ code: 'custom', path: [period.from ? 'to' : 'from'], message: 'Choose both a start and an end date.' });
    return;
  }
  if (period.from < todayInNepal()) {
    ctx.addIssue({ code: 'custom', path: ['from'], message: 'The start date cannot be in the past.' });
  }
  if (period.to < period.from) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: 'The end date must be on or after the start date.' });
  } else if (inclusiveDays(period.from, period.to) > MAX_RENTAL_PERIOD_DAYS) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: `Choose a period of at most ${MAX_RENTAL_PERIOD_DAYS} days.` });
  }
}

export const searchQuerySchema = z
  .object({
    // Whitespace is collapsed so "  bosch   drill " becomes the two terms "bosch drill".
    q: optionalQuery(
      z.string(singleValue).trim().max(100, 'Use at most 100 characters.')
        .transform((value) => value.replace(/\s+/g, ' ')),
    ),
    category: optionalQuery(
      z.string(singleValue).trim().toLowerCase().regex(/^[a-z0-9-]{1,80}$/, 'Choose a category from the list.'),
    ),
    city: optionalQuery(z.string(singleValue).trim().max(80, 'Use at most 80 characters.')),
    // One condition or a comma-separated list, e.g. condition=new,excellent
    condition: optionalQuery(
      z.string(singleValue)
        .transform((value) => [...new Set(value.split(',').map((part) => part.trim().toLowerCase()).filter(Boolean))])
        .pipe(z.array(z.enum(CONDITIONS, { errorMap: () => ({ message: 'Use new, excellent, good or fair.' }) }))),
    ),
    minRate: optionalQuery(queryMoney),
    maxRate: optionalQuery(queryMoney),
    from: optionalQuery(queryDate),
    to: optionalQuery(queryDate),
    sort: optionalQuery(z.enum(SEARCH_SORTS, { errorMap: () => ({ message: 'Use relevance, newest, price_asc, price_desc or distance.' }) })),
    // Nearby search: the searcher's chosen point (never stored) and a radius in kilometres.
    lat: optionalQuery(z.string(singleValue).pipe(coordinate('latitude', -90, 90))),
    lng: optionalQuery(z.string(singleValue).pipe(coordinate('longitude', -180, 180))),
    radiusKm: optionalQuery(z.coerce.number({ invalid_type_error: 'Enter the distance in kilometres.' })
      .min(1, 'Search at least 1 km around the point.').max(MAX_RADIUS_KM, `Search at most ${MAX_RADIUS_KM} km around the point.`)),
    // available=true keeps only listings free for the chosen dates.
    available: optionalQuery(z.enum(['true', 'false'], { errorMap: () => ({ message: 'Use true or false.' }) }).transform((value) => value === 'true')),
    page: z.preprocess(emptyToUndefined, z.coerce.number({ invalid_type_error: 'Use a page number.' }).int('Use a whole page number.').min(1, 'Pages start at 1.').max(1000, 'Use a page number up to 1000.').default(1)),
    pageSize: z.preprocess(emptyToUndefined, z.coerce.number({ invalid_type_error: 'Use a number.' }).int('Use a whole number.').min(1, 'Show at least 1 result.').max(48, 'Show at most 48 results per page.').default(12)),
  })
  .superRefine((query, ctx) => {
    checkPeriod(query, ctx, { required: false });
    if ((query.lat === undefined) !== (query.lng === undefined)) {
      ctx.addIssue({ code: 'custom', path: [query.lat === undefined ? 'lat' : 'lng'], message: 'Give both a latitude and a longitude.' });
    }
    const hasPoint = query.lat !== undefined && query.lng !== undefined;
    if (!hasPoint && query.radiusKm !== undefined) ctx.addIssue({ code: 'custom', path: ['radiusKm'], message: 'Choose a location to search around first.' });
    if (!hasPoint && query.sort === 'distance') ctx.addIssue({ code: 'custom', path: ['sort'], message: 'Choose a location to sort by distance.' });
    if (query.available && !(query.from && query.to)) ctx.addIssue({ code: 'custom', path: ['available'], message: 'Choose dates to show only available equipment.' });
    if (query.minRate && query.maxRate && Number(query.maxRate) < Number(query.minRate)) {
      ctx.addIssue({ code: 'custom', path: ['maxRate'], message: 'The maximum price must be at least the minimum price.' });
    }
  });
