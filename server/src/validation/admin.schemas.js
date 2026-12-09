// Query and body schemas for the administrative area and for problem reports.
// All strict: unknown filters or fields are rejected rather than ignored.
import { z } from 'zod';
import { REPORT_CATEGORIES, REPORT_STATUSES } from '../services/report.service.js';

const page = z.coerce.number().int().min(1).max(10_000).default(1);
const search = z.string().trim().max(100).optional().transform((value) => value || undefined);
const optionalEnum = (values, message) => z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.enum(values, { errorMap: () => ({ message }) }).optional(),
);

export const usersQuerySchema = z.object({
  q: search,
  role: optionalEnum(['renter', 'owner', 'admin'], 'Use renter, owner or admin.'),
  status: optionalEnum(['active', 'suspended'], 'Use active or suspended.'),
  page,
}).strict();

export const listingsQuerySchema = z.object({
  q: search,
  status: optionalEnum(['draft', 'active', 'inactive', 'suspended'], 'Use draft, active, inactive or suspended.'),
  page,
}).strict();

export const bookingsQuerySchema = z.object({
  q: search,
  status: optionalEnum(['pending', 'approved', 'rejected', 'cancelled', 'expired', 'active', 'returned', 'completed'], 'Choose a booking status.'),
  period: optionalEnum(['current', 'history'], 'Use current or history.'),
  page,
}).strict();

export const paymentsQuerySchema = z.object({
  q: search,
  component: optionalEnum(['rental_fee', 'security_deposit'], 'Use rental_fee or security_deposit.'),
  status: optionalEnum(['pending', 'paid', 'failed', 'refunded', 'cancelled', 'held', 'under_review', 'refund_pending', 'refund_failed', 'returned', 'retained', 'partially_retained'], 'Choose a payment status.'),
  acknowledgement: optionalEnum(['not_required', 'awaiting', 'confirmed', 'disputed', 'dispute_resolved'], 'Choose a renter acknowledgement.'),
  issue: optionalEnum(['disputed', 'claim_open', 'refund_failed', 'refund_pending'], 'Use disputed, claim_open, refund_failed or refund_pending.'),
  page,
}).strict();

export const auditQuerySchema = z.object({
  targetType: optionalEnum(['user', 'equipment', 'booking', 'user_report', 'payment_record', 'review'], 'Choose a record type.'),
  targetId: z.coerce.number().int().positive().optional(),
  action: z.string().trim().regex(/^[a-z_.]{1,64}$/, 'Use an action name such as user.suspend.').optional(),
  adminId: z.coerce.number().int().positive().optional(),
  page,
}).strict();

export const reportsQuerySchema = z.object({
  q: search,
  status: optionalEnum([...REPORT_STATUSES, 'active'], 'Use open, under_review, resolved, dismissed or active.'),
  targetType: optionalEnum(['booking', 'equipment', 'user'], 'Use booking, equipment or user.'),
  category: optionalEnum(REPORT_CATEGORIES, 'Choose a report category.'),
  page,
}).strict();

export const reasonSchema = z.object({
  reason: z.string({ required_error: 'Give a reason. It is recorded in the audit log.', invalid_type_error: 'Give a reason.' })
    .trim()
    .min(5, 'Give a reason of at least 5 characters. It is recorded in the audit log.')
    .max(500, 'Use at most 500 characters.'),
}).strict();

export const listingModerationSchema = z.object({
  decision: z.enum(['approve', 'reject', 'restore'], { errorMap: () => ({ message: 'Choose approve, reject or restore.' }) }),
  reason: z.string({ required_error: 'Give a reason. It is recorded in the audit log.', invalid_type_error: 'Give a reason.' })
    .trim()
    .min(5, 'Give a reason of at least 5 characters. It is recorded in the audit log.')
    .max(500, 'Use at most 500 characters.'),
}).strict();

export const reportUpdateSchema = z.object({
  status: z.enum(REPORT_STATUSES, { errorMap: () => ({ message: 'Choose open, under review, resolved or dismissed.' }) }),
  note: z.string({ required_error: 'Write a note about what was checked or done.', invalid_type_error: 'Write a note.' })
    .trim()
    .min(5, 'Write a note of at least 5 characters about what was checked or done.')
    .max(1000, 'Use at most 1000 characters.'),
}).strict();

export const createReportSchema = z.object({
  targetType: z.enum(['booking', 'equipment', 'user'], { errorMap: () => ({ message: 'Say whether this is about a booking, a listing or a person.' }) }),
  targetId: z.number({ required_error: 'Say what this report is about.', invalid_type_error: 'Say what this report is about.' }).int().positive(),
  category: z.enum(REPORT_CATEGORIES, { errorMap: () => ({ message: 'Choose what kind of problem this is.' }) }),
  description: z.string({ required_error: 'Describe what happened.', invalid_type_error: 'Describe what happened.' })
    .trim()
    .min(20, 'Describe what happened in at least 20 characters, with dates and details an administrator can check.')
    .max(4000, 'Use at most 4000 characters.'),
}).strict();
