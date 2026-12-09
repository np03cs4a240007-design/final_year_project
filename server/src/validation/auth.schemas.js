// Request body schemas for /api/auth.
// .strict() rejects unknown keys, so clients cannot set fields such as
// accountStatus or isDemoData (mass-assignment protection).
import { z } from 'zod';
import { email, fullName, newPassword } from './fields.js';

// Roles a person may choose when registering. 'admin' is deliberately absent:
// administrator accounts are created only with `npm run admin:create`.
export const SELF_SERVICE_ROLES = ['renter', 'owner'];

export const registerSchema = z
  .object({
    fullName,
    email,
    password: newPassword,
    role: z.enum(SELF_SERVICE_ROLES, {
      errorMap: () => ({ message: 'Choose whether you want to rent equipment or list your own.' }),
    }),
  })
  .strict();

export const loginSchema = z
  .object({
    email,
    password: z
      .string({ required_error: 'Enter your password.', invalid_type_error: 'Enter your password.' })
      .min(1, 'Enter your password.')
      .max(1000, 'Enter your password.'),
  })
  .strict();
