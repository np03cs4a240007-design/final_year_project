-- Payment and security-deposit RECORDS. EquipShare does not move money; these rows
-- record what the parties report (for example, cash handed over at pickup).
--
-- One table covers every money movement for a booking, distinguished by record_type:
--   rental_fee         renter pays the rental amount
--   security_deposit   renter hands over the deposit
--   deposit_refund     deposit (or part of it) returned to the renter
--   deposit_deduction  part of the deposit kept for damage/late return
-- status: pending (expected, not yet confirmed), recorded (confirmed), voided (entered in error).

CREATE TABLE payment_records (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id     BIGINT UNSIGNED NOT NULL,
  record_type    ENUM('rental_fee', 'security_deposit', 'deposit_refund', 'deposit_deduction') NOT NULL,
  amount         DECIMAL(10, 2)  NOT NULL,
  method         ENUM('cash', 'bank_transfer', 'digital_wallet', 'other') NULL,
  status         ENUM('pending', 'recorded', 'voided') NOT NULL DEFAULT 'pending',
  reference_note VARCHAR(255)    NULL,
  note           VARCHAR(500)    NULL,
  recorded_by    BIGINT UNSIGNED NULL,
  recorded_at    DATETIME(3)     NULL,
  created_at     DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at     DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_payment_records_booking (booking_id, record_type),
  KEY idx_payment_records_status (status, created_at),
  CONSTRAINT fk_payment_records_booking  FOREIGN KEY (booking_id)  REFERENCES bookings (id),
  CONSTRAINT fk_payment_records_recorder FOREIGN KEY (recorded_by) REFERENCES users (id),
  CONSTRAINT chk_payment_records_amount   CHECK (amount > 0),
  CONSTRAINT chk_payment_records_recorded CHECK (status <> 'recorded' OR recorded_at IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
