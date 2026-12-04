-- Security deposit hold, release and refund workflow.
--
-- EquipShare still moves no money. A deposit is held outside the platform (cash, transfer)
-- and recorded as 'manual', or recorded as 'simulated' for demonstrations. Refunds follow
-- the same mode: a manual refund is the owner's record of returning the money; a simulated
-- refund is a labelled test transaction whose outcome is set explicitly.
--
-- Deposit statuses (payment_records.status, component 'security_deposit'):
--   pending -> held                      deposit recorded as received
--   held -> under_review                 damage or missing item reported (claim opened)
--   under_review -> held                 claim resolved: renter accepted a deduction, an
--                                        administrator decided, or the claim was withdrawn
--   under_review -> retained             the authorised deduction is the whole deposit
--   held | refund_failed -> refund_pending   refund initiated (only after a verified return
--                                        AND the owner's after-return inspection, or after
--                                        the booking was cancelled)
--   refund_pending -> returned | partially_retained   refund confirmed (with/without deduction)
--   refund_pending -> refund_failed      refund failed; it can be initiated again
--   pending -> cancelled                 booking cancelled before the deposit was paid
--
-- deposit_refunds: one row per refund attempt. A stored generated key makes it impossible
--   to have two refunds in progress or two successful refunds for one deposit.
-- deposit_claims: damage / missing-item claims and their authorised outcome. At most one
--   open claim per deposit, again enforced by a generated unique key.

ALTER TABLE payment_records DROP CHECK chk_payment_records_status;

ALTER TABLE payment_records
  MODIFY status ENUM('pending', 'paid', 'failed', 'refunded', 'cancelled', 'held',
                     'under_review', 'refund_pending', 'refund_failed',
                     'returned', 'retained', 'partially_retained') NOT NULL DEFAULT 'pending';

ALTER TABLE payment_records
  ADD CONSTRAINT chk_payment_records_status CHECK (
    (component = 'rental_fee' AND status IN ('pending', 'paid', 'failed', 'refunded', 'cancelled'))
    OR (component = 'security_deposit' AND status IN ('pending', 'held', 'under_review', 'refund_pending', 'refund_failed',
                                                       'returned', 'retained', 'partially_retained', 'cancelled')));

ALTER TABLE payment_events
  MODIFY from_status ENUM('pending', 'paid', 'failed', 'refunded', 'cancelled', 'held',
                          'under_review', 'refund_pending', 'refund_failed',
                          'returned', 'retained', 'partially_retained') NULL,
  MODIFY to_status   ENUM('pending', 'paid', 'failed', 'refunded', 'cancelled', 'held',
                          'under_review', 'refund_pending', 'refund_failed',
                          'returned', 'retained', 'partially_retained') NOT NULL;

CREATE TABLE deposit_claims (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_record_id   BIGINT UNSIGNED NOT NULL,
  booking_id          BIGINT UNSIGNED NOT NULL,
  reason              ENUM('damage', 'missing_item', 'other') NOT NULL,
  description         VARCHAR(1000)   NOT NULL,
  condition_report_id BIGINT UNSIGNED NULL,
  opened_by           BIGINT UNSIGNED NOT NULL,
  opened_role         ENUM('owner', 'renter', 'admin') NOT NULL,
  status              ENUM('open', 'agreed', 'decided', 'withdrawn') NOT NULL DEFAULT 'open',
  proposed_deduction  DECIMAL(10, 2)  NULL,
  proposal_note       VARCHAR(500)    NULL,
  proposed_by         BIGINT UNSIGNED NULL,
  proposed_at         DATETIME(3)     NULL,
  deduction           DECIMAL(10, 2)  NULL,
  resolution          ENUM('renter_accepted', 'admin_decision', 'withdrawn') NULL,
  resolution_note     VARCHAR(500)    NULL,
  resolved_by         BIGINT UNSIGNED NULL,
  resolved_at         DATETIME(3)     NULL,
  created_at          DATETIME(3)     NOT NULL,
  open_key            BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status = 'open', payment_record_id, NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_deposit_claims_open (open_key),
  KEY idx_deposit_claims_record (payment_record_id, created_at),
  CONSTRAINT fk_deposit_claims_record    FOREIGN KEY (payment_record_id)   REFERENCES payment_records (id),
  CONSTRAINT fk_deposit_claims_booking   FOREIGN KEY (booking_id)          REFERENCES bookings (id),
  CONSTRAINT fk_deposit_claims_condition FOREIGN KEY (condition_report_id) REFERENCES condition_reports (id),
  CONSTRAINT fk_deposit_claims_opened_by FOREIGN KEY (opened_by)           REFERENCES users (id),
  CONSTRAINT fk_deposit_claims_proposer  FOREIGN KEY (proposed_by)         REFERENCES users (id),
  CONSTRAINT fk_deposit_claims_resolver  FOREIGN KEY (resolved_by)         REFERENCES users (id),
  CONSTRAINT chk_deposit_claims_resolved CHECK ((status = 'open') = (resolved_at IS NULL AND resolution IS NULL)),
  CONSTRAINT chk_deposit_claims_deduction CHECK ((status IN ('agreed', 'decided')) = (deduction IS NOT NULL) AND (deduction IS NULL OR deduction >= 0)),
  CONSTRAINT chk_deposit_claims_proposal CHECK (proposed_deduction IS NULL OR proposed_deduction > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE deposit_refunds (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_record_id  BIGINT UNSIGNED NOT NULL,
  booking_id         BIGINT UNSIGNED NOT NULL,
  amount             DECIMAL(10, 2)  NOT NULL,
  deduction          DECIMAL(10, 2)  NOT NULL DEFAULT 0.00,
  mode               ENUM('manual', 'simulated') NOT NULL,
  status             ENUM('pending', 'succeeded', 'failed') NOT NULL DEFAULT 'pending',
  method             ENUM('cash', 'bank_transfer', 'digital_wallet', 'other') NULL,
  method_detail      VARCHAR(60)     NULL,
  provider_reference VARCHAR(64)     NULL,
  failure_reason     VARCHAR(500)    NULL,
  initiated_by       BIGINT UNSIGNED NOT NULL,
  initiated_at       DATETIME(3)     NOT NULL,
  completed_by       BIGINT UNSIGNED NULL,
  completed_at       DATETIME(3)     NULL,
  active_key         BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status IN ('pending', 'succeeded'), payment_record_id, NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_deposit_refunds_active (active_key),
  KEY idx_deposit_refunds_record (payment_record_id, initiated_at),
  CONSTRAINT fk_deposit_refunds_record    FOREIGN KEY (payment_record_id) REFERENCES payment_records (id),
  CONSTRAINT fk_deposit_refunds_booking   FOREIGN KEY (booking_id)        REFERENCES bookings (id),
  CONSTRAINT fk_deposit_refunds_initiator FOREIGN KEY (initiated_by)      REFERENCES users (id),
  CONSTRAINT fk_deposit_refunds_completer FOREIGN KEY (completed_by)      REFERENCES users (id),
  CONSTRAINT chk_deposit_refunds_amount   CHECK (amount > 0 AND deduction >= 0),
  CONSTRAINT chk_deposit_refunds_done     CHECK ((status = 'pending') = (completed_at IS NULL)),
  CONSTRAINT chk_deposit_refunds_failure  CHECK ((status = 'failed') = (failure_reason IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
