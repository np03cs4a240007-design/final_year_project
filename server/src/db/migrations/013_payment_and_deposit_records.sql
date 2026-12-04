-- Module 5: payment and security-deposit RECORDS (no money is processed by EquipShare).
--
-- Replaces the placeholder payment_records table from migration 005. No application code
-- ever wrote to that table; its single pending/recorded/voided status could not express a
-- deposit's lifecycle.
--
-- payment_records: exactly one row per booking per component.
--   rental_fee        pending -> paid | failed;  failed -> paid;  paid -> refunded;
--                     pending | failed -> cancelled
--   security_deposit  pending -> held;  held -> returned | retained | partially_retained;
--                     pending -> cancelled
--   amount is copied from the booking's price snapshot when the booking is approved and
--   never changes afterwards.
--   renter_acknowledgement: outcomes that say money went back to the renter (refunded,
--   returned) or was kept from them (retained, partially_retained) await the renter's
--   confirmation or dispute.
-- payment_events: append-only audit trail of every change.

DROP TABLE payment_records;

CREATE TABLE payment_records (
  id                     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id             BIGINT UNSIGNED NOT NULL,
  component              ENUM('rental_fee', 'security_deposit') NOT NULL,
  amount                 DECIMAL(10, 2)  NOT NULL,
  status                 ENUM('pending', 'paid', 'failed', 'refunded', 'cancelled',
                              'held', 'returned', 'retained', 'partially_retained') NOT NULL DEFAULT 'pending',
  method                 ENUM('cash', 'bank_transfer', 'digital_wallet', 'other') NULL,
  method_detail          VARCHAR(60)     NULL,
  external_reference     VARCHAR(64)     NULL,
  recording_mode         ENUM('manual', 'simulated') NULL,
  retained_amount        DECIMAL(10, 2)  NULL,
  renter_acknowledgement ENUM('not_required', 'awaiting', 'confirmed', 'disputed') NOT NULL DEFAULT 'not_required',
  settled_at             DATETIME(3)     NULL,
  closed_at              DATETIME(3)     NULL,
  created_at             DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at             DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_records_component (booking_id, component),
  KEY idx_payment_records_status (component, status),
  KEY idx_payment_records_acknowledgement (renter_acknowledgement),
  CONSTRAINT fk_payment_records_booking FOREIGN KEY (booking_id) REFERENCES bookings (id),
  CONSTRAINT chk_payment_records_amount CHECK (amount > 0),
  CONSTRAINT chk_payment_records_status CHECK (
    (component = 'rental_fee' AND status IN ('pending', 'paid', 'failed', 'refunded', 'cancelled'))
    OR (component = 'security_deposit' AND status IN ('pending', 'held', 'returned', 'retained', 'partially_retained', 'cancelled'))),
  CONSTRAINT chk_payment_records_retained CHECK (
    (status IN ('retained', 'partially_retained')) = (retained_amount IS NOT NULL)
    AND (retained_amount IS NULL OR (retained_amount > 0 AND retained_amount <= amount))
    AND (status <> 'retained' OR retained_amount = amount)
    AND (status <> 'partially_retained' OR retained_amount < amount)),
  CONSTRAINT chk_payment_records_settled CHECK (
    status IN ('pending', 'failed', 'cancelled') OR (recording_mode IS NOT NULL AND settled_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE payment_events (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_record_id  BIGINT UNSIGNED NOT NULL,
  action             VARCHAR(32)     NOT NULL,
  from_status        ENUM('pending', 'paid', 'failed', 'refunded', 'cancelled',
                          'held', 'returned', 'retained', 'partially_retained') NULL,
  to_status          ENUM('pending', 'paid', 'failed', 'refunded', 'cancelled',
                          'held', 'returned', 'retained', 'partially_retained') NOT NULL,
  amount             DECIMAL(10, 2)  NULL,
  retained_amount    DECIMAL(10, 2)  NULL,
  method             ENUM('cash', 'bank_transfer', 'digital_wallet', 'other') NULL,
  method_detail      VARCHAR(60)     NULL,
  external_reference VARCHAR(64)     NULL,
  recording_mode     ENUM('manual', 'simulated') NULL,
  note               VARCHAR(500)    NULL,
  actor_id           BIGINT UNSIGNED NULL,
  actor_role         ENUM('renter', 'owner', 'admin', 'system') NOT NULL,
  created_at         DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_payment_events_record (payment_record_id, created_at),
  CONSTRAINT fk_payment_events_record FOREIGN KEY (payment_record_id) REFERENCES payment_records (id),
  CONSTRAINT fk_payment_events_actor  FOREIGN KEY (actor_id) REFERENCES users (id),
  CONSTRAINT chk_payment_events_actor CHECK ((actor_role = 'system') = (actor_id IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
