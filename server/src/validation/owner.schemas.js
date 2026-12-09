// Request schemas for the owner's workspace (/api/owner).
import { z } from 'zod';
import { inclusiveDays, isValidDateString, todayInNepal } from '../utils/dates.js';
import { optionalText } from './fields.js';

const date = (label) => z
  .string({ required_error: `Choose the ${label}.`, invalid_type_error: `Choose the ${label}.` })
  .refine(isValidDateString, 'Use a real date in YYYY-MM-DD format.');

export const blockedDatesSchema = z
  .object({ startDate: date('first day'), endDate: date('last day'), reason: optionalText(255) })
  .strict()
  .superRefine((body, ctx) => {
    if (body.startDate < todayInNepal()) ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Blocked dates cannot start in the past.' });
    if (body.endDate < body.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'The last day must be on or after the first day.' });
    else if (inclusiveDays(body.startDate, body.endDate) > 365) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Block at most 365 days at a time.' });
  });

const emptyToUndefined = (value) => (value === '' ? undefined : value);
const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'cancelled', 'held', 'under_review', 'refund_pending', 'refund_failed', 'returned', 'retained', 'partially_retained'];

export const ownerPaymentsQuerySchema = z.object({
  component: z.preprocess(emptyToUndefined, z.enum(['rental_fee', 'security_deposit'], { errorMap: () => ({ message: 'Use rental_fee or security_deposit.' }) }).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(PAYMENT_STATUSES, { errorMap: () => ({ message: 'Choose a status from the list.' }) }).optional()),
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(1000).default(1)),
}).strict();
