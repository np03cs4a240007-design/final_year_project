-- Administrator decisions on disputed payment outcomes.
--
-- A renter can dispute a refund or deposit outcome (renter_acknowledgement = 'disputed').
-- An administrator can now record a decision on that dispute: 'dispute_resolved'. The
-- decision (the owner's record stands, or the renter's dispute is upheld) and its reasons
-- are stored as a payment_events row and an admin_audit_logs entry. The decision NEVER changes
-- the record's amount or status: administrators cannot rewrite money history or confirm
-- payments; any correction needs the owner's own record, or the normal tools (claims,
-- reports, suspension).

ALTER TABLE payment_records
  MODIFY renter_acknowledgement ENUM('not_required', 'awaiting', 'confirmed', 'disputed', 'dispute_resolved') NOT NULL DEFAULT 'not_required';
