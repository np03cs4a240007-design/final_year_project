-- Bookings and their status history.
--
-- Lifecycle:  pending -> approved -> active (picked up) -> returned -> completed (deposit settled)
--             pending -> rejected | cancelled | expired
--             approved -> cancelled
-- "Overdue" is not stored: it is computed as status = 'active' AND end_date < today.
--
-- The owner is NOT stored on bookings; it is always equipment.owner_id.
-- daily_rate, rental_amount and deposit_amount are deliberate snapshots of the price
-- at booking time, so later listing edits never change an existing booking.
-- start_date and end_date are inclusive calendar dates.
--
-- Overlap prevention (MySQL has no exclusion constraints) is enforced by the booking
-- service inside a transaction that locks the equipment row (SELECT ... FOR UPDATE)
-- before checking for overlapping approved/active bookings and blocked dates.

CREATE TABLE bookings (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_reference CHAR(10)        NOT NULL,
  equipment_id      BIGINT UNSIGNED NOT NULL,
  renter_id         BIGINT UNSIGNED NOT NULL,
  start_date        DATE            NOT NULL,
  end_date          DATE            NOT NULL,
  daily_rate        DECIMAL(10, 2)  NOT NULL,
  rental_amount     DECIMAL(10, 2)  NOT NULL,
  deposit_amount    DECIMAL(10, 2)  NOT NULL,
  status            ENUM('pending', 'approved', 'rejected', 'cancelled', 'expired',
                         'active', 'returned', 'completed') NOT NULL DEFAULT 'pending',
  renter_note       VARCHAR(1000)   NULL,
  owner_note        VARCHAR(1000)   NULL,
  created_at        DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_bookings_reference (booking_reference),
  KEY idx_bookings_equipment_schedule (equipment_id, status, start_date, end_date),
  KEY idx_bookings_renter (renter_id, status, start_date),
  CONSTRAINT fk_bookings_equipment FOREIGN KEY (equipment_id) REFERENCES equipment (id),
  CONSTRAINT fk_bookings_renter    FOREIGN KEY (renter_id)    REFERENCES users (id),
  CONSTRAINT chk_bookings_dates    CHECK (end_date >= start_date),
  CONSTRAINT chk_bookings_rate     CHECK (daily_rate > 0),
  CONSTRAINT chk_bookings_deposit  CHECK (deposit_amount >= 0),
  CONSTRAINT chk_bookings_amount   CHECK (rental_amount = daily_rate * (DATEDIFF(end_date, start_date) + 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Append-only trail of every status change, used for the booking timeline.
-- changed_by is NULL when the system made the change (for example, expiring a request).
CREATE TABLE booking_status_history (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id  BIGINT UNSIGNED NOT NULL,
  from_status ENUM('pending', 'approved', 'rejected', 'cancelled', 'expired',
                   'active', 'returned', 'completed') NULL,
  to_status   ENUM('pending', 'approved', 'rejected', 'cancelled', 'expired',
                   'active', 'returned', 'completed') NOT NULL,
  changed_by  BIGINT UNSIGNED NULL,
  note        VARCHAR(500)    NULL,
  created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_booking_status_history_booking (booking_id, created_at),
  CONSTRAINT fk_booking_status_history_booking FOREIGN KEY (booking_id) REFERENCES bookings (id),
  CONSTRAINT fk_booking_status_history_user    FOREIGN KEY (changed_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
