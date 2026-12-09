// Request schema for payment and deposit actions. The schema is strict: fields such as
// cardNumber, cvv or status can never be sent. Which fields each action needs is checked
// in services/payment.service.js, so the messages can name the missing field.
import { z } from 'zod';

export const PAYMENT_ACTIONS = [
  'mark_paid', 'mark_failed', 'mark_refunded',            // rental fee
  'mark_held',                                            // security deposit received
  'release_deposit', 'complete_refund',                   // deposit refund (after return + inspection)
  'open_claim', 'propose_deduction', 'accept_deduction',  // damage / missing-item claims
  'decide_claim', 'withdraw_claim',
  'cancel',                                               // either (administrators)
  'confirm_receipt', 'dispute',                           // renter acknowledgement
  'resolve_dispute',                                      // administrator decision on a dispute
];
export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'digital_wallet', 'other'];
export const RECORDING_MODES = ['manual', 'simulated'];

const MONEY = /^\d{1,8}(\.\d{1,2})?$/;

const money = (label) => z
  .preprocess(
    (value) => (typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : value),
    z.string({ invalid_type_error: `Enter the ${label} in rupees.` })
      .regex(MONEY, `Enter the ${label} in rupees with at most 2 decimal places, e.g. 1500.`),
  )
  .transform((value) => Number(value).toFixed(2))
  .optional();

// A 13-19 digit run (ignoring spaces and dashes) looks like a payment card number.
export function looksLikeCardNumber(text) {
  return typeof text === 'string' && /\d{13,19}/.test(text.replace(/[\s-]/g, ''));
}
// Optional free text: '' means "not given"; card-number-like content is refused.
const optionalSafeText = (schema) => z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  schema.refine(
    (value) => !looksLikeCardNumber(value),
    'Do not enter card numbers or other payment credentials. Use a receipt or transaction reference instead.',
  ).optional(),
);

export const paymentActionSchema = z
  .object({
    action: z.enum(PAYMENT_ACTIONS, { errorMap: () => ({ message: 'Choose a valid payment action.' }) }),
    amount: money('amount'),
    // Deposit claims: the amount to keep (proposed by the owner, confirmed by the renter, or decided by an administrator).
    deductionAmount: money('amount kept'),
    outcome: z.enum(['succeeded', 'failed'], { errorMap: () => ({ message: 'Choose succeeded or failed.' }) }).optional(),
    disputeOutcome: z.enum(['record_stands', 'renter_upheld'], { errorMap: () => ({ message: 'Choose whether the record stands or the dispute is upheld.' }) }).optional(),
    claimReason: z.enum(['damage', 'missing_item', 'other'], { errorMap: () => ({ message: 'Choose damage, missing item or other.' }) }).optional(),
    method: z.enum(PAYMENT_METHODS, { errorMap: () => ({ message: 'Choose cash, bank transfer, digital wallet or other.' }) }).optional(),
    methodDetail: optionalSafeText(z.string().trim().max(60, 'Use at most 60 characters.')),
    reference: optionalSafeText(
      z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]{2,63}$/, 'Use 3–64 letters, numbers, spaces or . _ / - characters.'),
    ),
    mode: z.enum(RECORDING_MODES, { errorMap: () => ({ message: 'Choose manual record or simulated.' }) }).optional(),
    note: optionalSafeText(z.string().trim().max(500, 'Use at most 500 characters.')),
  })
  .strict();
