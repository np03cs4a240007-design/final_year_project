import { BOOKING_STATUS_LABELS } from '../../utils/booking.js';

// A booking status badge. Colour is reserved for what needs attention from this viewer
// (a pending request for the owner) and for live bookings; closed ones are muted.
const TONES = {
  attention: 'border-warn/40 bg-warn-bg text-warn',
  live: 'border-forest/40 bg-forest-tint text-forest',
  done: 'border-line bg-surface-raised text-ink',
  closed: 'border-line bg-transparent text-sage',
};

export function bookingTone(status, viewerRole) {
  if (status === 'pending') return viewerRole === 'owner' ? 'attention' : 'done';
  if (status === 'approved' || status === 'active') return 'live';
  if (['rejected', 'cancelled', 'expired'].includes(status)) return 'closed';
  return 'done';
}

export default function BookingStatusText({ status, viewerRole, className = '' }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${TONES[bookingTone(status, viewerRole)]} ${className}`}>
      {BOOKING_STATUS_LABELS[status] ?? status}
    </span>
  );
}
