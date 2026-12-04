// Labels and error explanations for QR pickup and return.
import { formatDateTime } from './format.js';

export const STAGE_LABELS = { pickup: 'Pickup', return: 'Return' };
export const METHOD_LABELS = { qr_scan: 'QR code scanned', manual_code: 'Manual code entered' };

// Everything the scanner can be told by the server, as a short title plus what to do next.
// The server message (which names times and references) is always shown as well.
const ERROR_TITLES = {
  HANDOVER_CODE_EXPIRED: ['Code expired', 'Ask the renter to tap “Show a new code”, then scan again.'],
  HANDOVER_CODE_REPLACED: ['Old code', 'The renter has opened a newer code. Scan the one on their screen now.'],
  HANDOVER_CODE_LOCKED: ['Code disabled', 'Ask the renter to open a new code.'],
  HANDOVER_CODE_USED: ['Code already used', 'Ask the renter to open a new code.'],
  HANDOVER_CODE_INVALID: ['Code not recognised', 'Make sure you are scanning the EquipShare code on the renter’s screen.'],
  HANDOVER_WRONG_BOOKING: ['Wrong booking', 'This code is for another booking. Check you are handing over the right item.'],
  HANDOVER_ALREADY_RECORDED: ['Already recorded', 'Nothing more to do for this step.'],
  HANDOVER_NOT_PARTICIPANT: ['Not your booking', 'Only the owner of this equipment can confirm its handover.'],
  HANDOVER_OWNER_MUST_SCAN: ['The owner scans this code', 'Handovers are confirmed from the equipment owner’s account.'],
  BOOKING_NOT_FOUND: ['Booking not found', 'Choose one of your bookings.'],
  PICKUP_TOO_EARLY: ['Too early for pickup', null],
  PICKUP_WINDOW_CLOSED: ['Pickup period over', null],
  PREVIOUS_RENTAL_ACTIVE: ['Item still out', 'Record the return of the earlier rental first.'],
  RETURN_BEFORE_PICKUP: ['Not picked up yet', 'The pickup must be verified before the return.'],
  HANDOVER_NOT_ALLOWED: ['Handover not possible', null],
  TOO_MANY_ATTEMPTS: ['Too many attempts', null],
  NETWORK_ERROR: ['No connection', 'Try again. If the step was already recorded, you will be shown when.'],
};

// { title, message, hint, tone, event } for an ApiError from preview/confirm.
export function describeHandoverError(error) {
  const [title, hint] = ERROR_TITLES[error.code] ?? ['Not recorded', null];
  const event = error.data?.error?.event ?? null;
  return {
    title,
    message: error.message,
    hint,
    event,
    // A repeated scan is not a failure: the step happened, at the time shown.
    tone: error.code === 'HANDOVER_ALREADY_RECORDED' ? 'info' : 'error',
  };
}

export function formatEventTime(event) {
  return formatDateTime(event.verifiedAt);
}

// '+75' minutes -> '1 h 15 min late'; used for returns.
export function lateness(event) {
  const minutes = event.minutesFromSchedule;
  if (!event.late || minutes <= 0) return null;
  const hours = Math.floor(minutes / 60);
  return `${hours ? `${hours} h ` : ''}${minutes % 60 ? `${minutes % 60} min ` : ''}after the agreed return time`;
}

// Reads a handover token from a scanned value: the QR link (…/scan#t=TOKEN) or a bare token.
export function tokenFromScan(text) {
  const match = /[#&?]t=([A-Za-z0-9_-]+)/.exec(text ?? '');
  return match ? match[1] : String(text ?? '').trim();
}
