// Request schemas for bookings and availability checks.
// Times must be ISO 8601 with an explicit offset (e.g. 2026-11-15T09:00:00+05:45 or ...Z)
// so the server never guesses a time zone, and must be whole minutes.
import { z } from 'zod';
import { optionalText } from './fields.js';

export const MAX_ADVANCE_DAYS = 365;
export const MAX_PERIOD_DAYS = 365;
const DAY_MS = 86_400_000;

function instant(label) {
  return z
    .string({ required_error: `Choose the ${label}.`, invalid_type_error: `Choose the ${label}.` })
    .datetime({ offset: true, message: `Give the ${label} as a date and time with a time zone, e.g. 2026-11-15T09:00:00+05:45.` })
    .transform((value) => new Date(value))
    .refine((date) => date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0, `Give the ${label} in whole minutes.`);
}

// Shared rules for any rental period: start in the future, end after start, bounded.
function checkPeriod(period, ctx) {
  if (!(period.startAt instanceof Date) || !(period.endAt instanceof Date)) return;
  const now = Date.now();
  if (period.startAt.getTime() <= now) {
    ctx.addIssue({ code: 'custom', path: ['startAt'], message: 'The pickup time must be in the future.' });
  } else if (period.startAt.getTime() > now + MAX_ADVANCE_DAYS * DAY_MS) {
    ctx.addIssue({ code: 'custom', path: ['startAt'], message: `Bookings can be made at most ${MAX_ADVANCE_DAYS} days ahead.` });
  }
  if (period.endAt.getTime() <= period.startAt.getTime()) {
    ctx.addIssue({ code: 'custom', path: ['endAt'], message: 'The return time must be after the pickup time.' });
  } else if (period.endAt.getTime() - period.startAt.getTime() > MAX_PERIOD_DAYS * DAY_MS) {
    ctx.addIssue({ code: 'custom', path: ['endAt'], message: `A rental can last at most ${MAX_PERIOD_DAYS} days.` });
  }
}

export const periodQuerySchema = z
  .object({ startAt: instant('pickup time'), endAt: instant('return time') })
  .superRefine(checkPeriod);

export const createBookingSchema = z
  .object({
    equipmentId: z.coerce
      .number({ required_error: 'Choose the equipment.', invalid_type_error: 'Choose the equipment.' })
      .int('Choose the equipment.')
      .positive('Choose the equipment.'),
    startAt: instant('pickup time'),
    endAt: instant('return time'),
    renterNote: optionalText(1000),
  })
  .strict()
  .superRefine(checkPeriod);

export const approveSchema = z.object({ note: optionalText(1000) }).strict();
export const rejectSchema = z.object({ reason: optionalText(1000) }).strict();
export const cancelSchema = z.object({ reason: optionalText(1000) }).strict();

export const BOOKING_STATUSES = ['pending', 'approved', 'rejected', 'cancelled', 'expired', 'active', 'returned', 'completed'];
