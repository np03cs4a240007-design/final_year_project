// Labels for payment and deposit records. Wording never implies that EquipShare moved money.

export const FEE_STATUS_LABELS = {
  pending: 'Not paid yet',
  paid: 'Paid',
  failed: 'Payment failed',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

export const DEPOSIT_STATUS_LABELS = {
  pending: 'Not received yet',
  held: 'Held by the owner',
  under_review: 'Under review: claim open',
  refund_pending: 'Refund in progress',
  refund_failed: 'Refund failed',
  returned: 'Returned',
  retained: 'Kept by the owner',
  partially_retained: 'Partly kept',
  cancelled: 'Cancelled',
};

export function paymentStatusLabel(component, status) {
  return (component === 'rental_fee' ? FEE_STATUS_LABELS : DEPOSIT_STATUS_LABELS)[status] ?? status;
}

export const METHOD_LABELS = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  digital_wallet: 'Digital wallet',
  other: 'Other',
};

export const MODE_LABELS = {
  manual: 'Manual record',
  simulated: 'Simulated (demo only)',
};

export const ACKNOWLEDGEMENT_LABELS = {
  awaiting: 'Waiting for the renter to confirm',
  confirmed: 'Confirmed by the renter',
  disputed: 'Disputed by the renter',
  dispute_resolved: 'Dispute reviewed by an administrator',
};

export const COMPONENT_LABELS = { rental_fee: 'Rental fee', security_deposit: 'Security deposit' };

export const ACTION_LABELS = {
  mark_paid: 'Record payment received',
  mark_failed: 'Mark payment as failed',
  mark_refunded: 'Record refund',
  mark_held: 'Record deposit received',
  release_deposit: 'Release deposit (start refund)',
  complete_refund: 'Record refund result',
  open_claim: 'Report damage or missing item',
  propose_deduction: 'Propose amount to keep',
  accept_deduction: 'Accept proposed amount',
  decide_claim: 'Decide claim',
  withdraw_claim: 'Withdraw claim',
  cancel: 'Cancel this record',
  confirm_receipt: 'Confirm',
  dispute: 'Dispute',
  resolve_dispute: 'Record dispute decision',
};

export const HISTORY_ACTION_LABELS = {
  created: 'Expected amount recorded',
  booking_cancelled: 'Cancelled with the booking',
  mark_paid: 'Recorded as paid',
  mark_failed: 'Recorded as failed',
  mark_refunded: 'Recorded as refunded',
  mark_held: 'Recorded as received',
  mark_returned: 'Recorded as returned',
  mark_retained: 'Recorded as kept',
  release_deposit: 'Refund started',
  refund_succeeded: 'Refund confirmed',
  refund_failed: 'Refund failed',
  claim_opened: 'Claim opened (deposit under review)',
  open_claim: 'Claim opened (deposit under review)',
  propose_deduction: 'Amount to keep proposed',
  accept_deduction: 'Proposed amount accepted by the renter',
  decide_claim: 'Claim decided by an administrator',
  withdraw_claim: 'Claim withdrawn',
  cancel: 'Record cancelled',
  confirm_receipt: 'Confirmed by the renter',
  dispute: 'Disputed by the renter',
  resolve_dispute: 'Dispute decided by an administrator',
};

export const ACTOR_LABELS = { renter: 'renter', owner: 'owner', admin: 'administrator', system: 'EquipShare' };

// Actions that record money changing hands (amount, method and mode are required).
export const MONEY_ACTIONS = new Set(['mark_paid', 'mark_refunded', 'mark_held']);
export const NOTE_REQUIRED_ACTIONS = new Set(['mark_failed', 'mark_refunded', 'cancel', 'dispute', 'open_claim', 'propose_deduction', 'decide_claim', 'withdraw_claim', 'resolve_dispute']);

// An administrator's decision on a disputed record. It never changes the amount or status.
export const DISPUTE_OUTCOME_LABELS = { record_stands: 'The record stands as written', renter_upheld: 'The renter’s dispute is upheld' };

export const CLAIM_REASON_LABELS = { damage: 'Damage', missing_item: 'Missing item', other: 'Other problem' };
export const CLAIM_STATUS_LABELS = { open: 'Open', agreed: 'Agreed with the renter', decided: 'Decided by an administrator', withdrawn: 'Withdrawn' };
export const REFUND_STATUS_LABELS = { pending: 'In progress', succeeded: 'Succeeded', failed: 'Failed' };

// Statuses that need attention from the person viewing.
export function needsAttention(record, viewerRole) {
  if (record.renterAcknowledgement === 'disputed') return true;
  if (viewerRole === 'renter') return record.renterAcknowledgement === 'awaiting';
  return ['failed', 'refund_failed', 'under_review'].includes(record.status);
}
