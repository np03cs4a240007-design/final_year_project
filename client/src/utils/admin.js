// Labels for reports, accounts and audit entries.

export const REPORT_CATEGORY_LABELS = {
  damage: 'Damage',
  no_show: 'No-show',
  late_return: 'Late return',
  misleading_listing: 'Misleading listing',
  payment_issue: 'Payment issue',
  conduct: 'Conduct',
  other: 'Other',
};

export const REPORT_STATUS_LABELS = { open: 'Open', under_review: 'Under review', resolved: 'Resolved', dismissed: 'Dismissed' };
export const REPORT_TARGET_LABELS = { booking: 'Booking', equipment: 'Listing', user: 'Person' };
export const ACCOUNT_STATUS_LABELS = { active: 'Active', suspended: 'Suspended' };
export const ROLE_LABELS = { renter: 'Renter', owner: 'Owner', admin: 'Administrator' };

// Audit actions in plain words.
export const AUDIT_ACTION_LABELS = {
  'user.suspend': 'Suspended account',
  'user.reactivate': 'Reactivated account',
  'equipment.status_change': 'Changed listing status',
  'equipment.update': 'Edited listing',
  'booking.cancel': 'Cancelled booking',
  'report.status_change': 'Changed report status',
  'report.note': 'Added report note',
  'review.hide': 'Hid review',
  'review.restore': 'Restored review',
  'equipment.approve': 'Approved listing',
  'equipment.reject': 'Rejected and removed listing',
  'equipment.restore': 'Restored listing',
  'payment.resolve_dispute': 'Decided payment dispute',
  'payment.decide_claim': 'Decided deposit claim',
  'payment.cancel': 'Cancelled payment record',
  'payment.release_deposit': 'Started deposit refund',
};
export const auditActionLabel = (action) => AUDIT_ACTION_LABELS[action] ?? action.replace(/^payment\./, 'Payment: ').replace(/_/g, ' ');

// Where an audited record can be opened in the app.
export function auditTargetLink(entry) {
  switch (entry.targetType) {
    case 'user': return `/admin/users/${entry.targetId}`;
    case 'equipment': return `/admin/listings/${entry.targetId}`;
    case 'booking': return `/bookings/${entry.targetId}`;
    case 'user_report': return `/admin/reports/${entry.targetId}`;
    case 'payment_record': return entry.details?.bookingId ? `/bookings/${entry.details.bookingId}` : null;
    default: return null;
  }
}

// A small tag: 'current' items are highlighted, 'history' items are muted.
export const TONE_CLASSES = {
  danger: 'border-danger text-danger',
  warn: 'border-warn text-warn',
  ok: 'border-forest text-forest',
  muted: 'border-line text-sage',
};
