// Request schema for checking and confirming a handover. Strict: the client cannot send a
// stage, status, timestamp or user; those come from the token row and the server clock.
// Send EITHER { token } (what the QR scanner read) OR { bookingId, code } (manual fallback).
import { z } from 'zod';

const id = (message) => z.coerce.number({ invalid_type_error: message }).int(message).positive(message);

export const handoverVerifySchema = z
  .object({
    token: z.string({ invalid_type_error: 'Scan the QR code again.' }).trim().min(1, 'Scan the QR code again.').max(512, 'This is not an EquipShare QR code.').optional(),
    bookingId: id('Choose the booking.').optional(),
    code: z.string({ invalid_type_error: 'Enter the code from the renter’s screen.' })
      .trim()
      .regex(/^[A-Za-z0-9]{4}[\s-]?[A-Za-z0-9]{4}$/, 'Enter the 8-character code from the renter’s screen, e.g. K7QM-2PXW.')
      .optional(),
    expectedBookingId: id('Unknown booking.').optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    const manual = body.bookingId !== undefined || body.code !== undefined;
    if (body.token !== undefined && manual) {
      ctx.addIssue({ code: 'custom', path: ['token'], message: 'Send either a scanned QR code or a manual code, not both.' });
    } else if (body.token === undefined && !manual) {
      ctx.addIssue({ code: 'custom', path: ['token'], message: 'Scan the QR code or enter the manual code.' });
    } else if (manual && body.bookingId === undefined) {
      ctx.addIssue({ code: 'custom', path: ['bookingId'], message: 'Choose the booking this code is for.' });
    } else if (manual && body.code === undefined) {
      ctx.addIssue({ code: 'custom', path: ['code'], message: 'Enter the code from the renter’s screen.' });
    }
  });

export const issueCodeSchema = z.object({}).strict();
