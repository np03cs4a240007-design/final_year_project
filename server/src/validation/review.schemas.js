// Review request schemas. Strict: the client cannot send a reviewer, booking, listing,
// owner, status or date; those come from the URL, the session and the database.
import { z } from 'zod';

const emptyToUndefined = (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

export const createReviewSchema = z
  .object({
    subject: z.enum(['equipment', 'owner'], { errorMap: () => ({ message: 'Choose whether you are reviewing the equipment or the owner.' }) }),
    // A JSON whole number from 1 to 5. Strings, decimals and other values are refused.
    rating: z
      .number({ required_error: 'Choose a rating from 1 to 5.', invalid_type_error: 'Choose a rating from 1 to 5.' })
      .int('Choose a whole number of stars from 1 to 5.')
      .min(1, 'Choose a rating from 1 to 5.')
      .max(5, 'Choose a rating from 1 to 5.'),
    comment: z.preprocess(
      emptyToUndefined,
      z.string({ invalid_type_error: 'Write your review as text.' }).trim().max(2000, 'Use at most 2000 characters.').optional(),
    ),
  })
  .strict();

export const moderateReviewSchema = z
  .object({
    action: z.enum(['hide', 'restore'], { errorMap: () => ({ message: 'Choose hide or restore.' }) }),
    reason: z
      .string({ required_error: 'Give a reason. It is recorded in the audit log.', invalid_type_error: 'Give a reason.' })
      .trim()
      .min(5, 'Give a reason of at least 5 characters. It is recorded in the audit log.')
      .max(500, 'Use at most 500 characters.'),
  })
  .strict();

const positiveInt = (fallback, max) => z.coerce.number().int().min(1).max(max).default(fallback);

export const listingReviewsQuerySchema = z.object({ page: positiveInt(1, 1000), pageSize: positiveInt(10, 50) }).strict();

export const moderationQuerySchema = z
  .object({
    status: z.enum(['published', 'hidden'], { errorMap: () => ({ message: 'Use published or hidden.' }) }).optional(),
    page: positiveInt(1, 1000),
  })
  .strict();
