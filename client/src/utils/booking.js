// Booking display helpers. All times are shown in Nepal time (UTC+05:45, no DST).

export const NEPAL_OFFSET = '+05:45';
const NEPAL_OFFSET_MS = 345 * 60_000;

export const BOOKING_STATUS_LABELS = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  expired: 'Expired',
  active: 'Active',
  returned: 'Returned',
  completed: 'Completed',
};

// Where the owner's decision stands, in words (shown next to the status).
export const OWNER_APPROVAL_LABELS = {
  pending: 'Waiting for the owner',
  approved: 'Approved by the owner',
  rejected: 'Rejected by the owner',
  cancelled: 'Cancelled',
  expired: 'Owner did not respond in time',
  active: 'Approved by the owner',
  returned: 'Approved by the owner',
  completed: 'Approved by the owner',
};

export const BOOKING_STATUS_HELP = {
  pending: 'The owner has not decided yet. The dates are held until the request expires.',
  approved: 'The owner accepted the request. Pickup is verified in person with a QR code.',
  rejected: 'The owner declined the request. The dates are free again.',
  cancelled: 'This booking was cancelled. The dates are free again.',
  expired: 'The owner did not respond in time, so the request lapsed.',
  active: 'The equipment has been picked up. Its return is verified the same way.',
  returned: 'The equipment has been returned. The booking completes once the payment records are settled.',
  completed: 'The rental is finished: returned, with payment records settled.',
};

export const HISTORY_LABELS = {
  pending: 'Request sent',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  expired: 'Expired',
  active: 'Picked up',
  returned: 'Returned',
  completed: 'Completed',
};

export const ACTOR_LABELS = { renter: 'by the renter', owner: 'by the owner', administrator: 'by an administrator', system: 'automatically' };

// Groups used by the renter's and owner's booking lists.
export const BOOKING_GROUPS = [
  { key: 'requests', label: 'Pending', statuses: ['pending'] },
  { key: 'upcoming', label: 'Approved', statuses: ['approved'] },
  { key: 'active', label: 'Active', statuses: ['active'] },
  { key: 'past', label: 'Completed', statuses: ['returned', 'completed'] },
  { key: 'closed', label: 'Rejected & cancelled', statuses: ['rejected', 'cancelled', 'expired'] },
];

// '2026-11-15', '09:00' -> '2026-11-15T09:00:00+05:45'
export function nepalInstant(date, time) {
  return `${date}T${time}:00${NEPAL_OFFSET}`;
}

// The Nepal calendar date and HH:MM time of an instant.
export function nepalParts(iso) {
  const shifted = new Date(new Date(iso).getTime() + NEPAL_OFFSET_MS).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}

// UTC milliseconds at which a Nepal calendar day starts.
export function nepalDayStartMs(date) {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) - NEPAL_OFFSET_MS;
}

export function addDaysToDate(date, days) {
  return new Date(nepalDayStartMs(date) + days * 86_400_000 + NEPAL_OFFSET_MS).toISOString().slice(0, 10);
}

// 3000 -> '2 days 2 hours'
export function formatDuration(minutes) {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = [];
  if (days) parts.push(`${days} day${days === 1 ? '' : 's'}`);
  if (hours) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`);
  if (mins) parts.push(`${mins} min`);
  return parts.join(' ') || '0 min';
}

const whenFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

// '2026-11-15T03:15:00Z' -> 'Sun 15 Nov 2026, 09:00'
export function formatWhen(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : whenFormatter.format(date);
}

// Half-hour steps for time selects.
export const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
