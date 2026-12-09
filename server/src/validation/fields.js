// Reusable field rules shared by several request schemas.
// Messages are written for end users because the frontend shows them next to the field.
import { z } from 'zod';

export const email = z
  .string({ required_error: 'Enter your email address.', invalid_type_error: 'Enter your email address.' })
  .trim()
  .toLowerCase()
  .min(1, 'Enter your email address.')
  .max(255, 'Use at most 255 characters.')
  .email('Enter a valid email address, for example name@example.com.');

// bcrypt only uses the first 72 bytes of a password, so longer ones are rejected
// rather than silently truncated.
export const newPassword = z
  .string({ required_error: 'Enter a password.', invalid_type_error: 'Enter a password.' })
  .min(8, 'Use at least 8 characters.')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Use at most 72 characters.')
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), 'Include at least one letter and one number.');

export const fullName = z
  .string({ required_error: 'Enter your full name.', invalid_type_error: 'Enter your full name.' })
  .trim()
  .min(2, 'Enter your full name.')
  .max(120, 'Use at most 120 characters.');

const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

// An optional, clearable text field: '' or null clears it, undefined leaves it unchanged.
export function optionalText(max) {
  return z
    .preprocess(emptyToNull, z.string({ invalid_type_error: 'Enter text.' }).trim().max(max, `Use at most ${max} characters.`).nullable())
    .optional();
}

export const optionalPhone = z
  .preprocess(
    emptyToNull,
    z
      .string({ invalid_type_error: 'Enter a phone number.' })
      .trim()
      .regex(/^\+?[0-9][0-9\s-]{6,18}$/, 'Enter a valid phone number, for example 9841234567.')
      .nullable(),
  )
  .optional();
