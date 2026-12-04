import { formatNPR } from './format.js';

export const CONDITION_LABELS = {
  new: 'New',
  excellent: 'Excellent',
  good: 'Good',
  fair: 'Fair',
};

export const CONDITION_HINTS = {
  new: 'Unused, in original packaging.',
  excellent: 'Lightly used, no visible wear.',
  good: 'Normal signs of use, fully working.',
  fair: 'Noticeable wear, fully working.',
};

export const STATUS_LABELS = {
  draft: 'Draft',
  active: 'Active',
  inactive: 'Inactive',
  suspended: 'Suspended',
};

export const STATUS_DESCRIPTIONS = {
  draft: 'Not visible to renters yet.',
  active: 'Visible in search and open to booking requests.',
  inactive: 'Hidden from search. Existing bookings are kept.',
  suspended: 'Hidden by an administrator. Contact EquipShare support.',
};

const UNIT_LABELS = { day: 'day' };

// formatRate('450.00', 'day') -> 'Rs. 450 / day'
export function formatRate(amount, unit = 'day') {
  return `${formatNPR(amount)} / ${UNIT_LABELS[unit] ?? unit}`;
}

export function formatLocation(location) {
  return [location?.area, location?.city].filter(Boolean).join(', ');
}

export function formatRentalLimits(min, max) {
  if (min === max) return `${min} day${min === 1 ? '' : 's'} exactly`;
  return `${min}–${max} days`;
}
