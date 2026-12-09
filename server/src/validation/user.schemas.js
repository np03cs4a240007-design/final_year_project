// Request schemas for /api/users. Only profile fields are editable; email, role and
// account status are not accepted here (strict schemas reject unknown keys).
import { z } from 'zod';
import { fullName, newPassword, optionalPhone, optionalText } from './fields.js';

export const updateProfileSchema = z
  .object({
    fullName: fullName.optional(),
    phone: optionalPhone,
    city: optionalText(80),
    addressLine: optionalText(255),
    bio: optionalText(1000),
  })
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, { message: 'Change at least one field before saving.' });

export const THEMES = ['system', 'light', 'dark'];

export const updatePreferencesSchema = z
  .object({
    theme: z.enum(THEMES, { errorMap: () => ({ message: 'Choose light, dark or system.' }) }),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ required_error: 'Enter your current password.', invalid_type_error: 'Enter your current password.' })
      .min(1, 'Enter your current password.')
      .max(1000, 'Enter your current password.'),
    newPassword,
  })
  .strict()
  .refine((body) => body.currentPassword !== body.newPassword, {
    path: ['newPassword'],
    message: 'Choose a password that is different from your current one.',
  });

export const userIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});
