-- Module 4: bookings use half-open time ranges [start_at, end_at) in UTC.
--
-- Two bookings overlap when a.start_at < b.end_at AND a.end_at > b.start_at, so one
-- rental may end at exactly the moment the next begins.
-- rental_days = number of started 24-hour periods (CEIL(duration / 24 h)); the price
-- is daily_rate * rental_days. Times are whole minutes, so both CHECKs are exact.
-- expires_at: when a pending request stops holding the dates if the owner hasn't decided.
--
-- Existing rows (inclusive DATE ranges) are converted to Nepal-time midnights
-- (UTC+05:45, i.e. 345 minutes): [start_date 00:00, end_date + 1 day 00:00).

ALTER TABLE bookings
  DROP CHECK chk_bookings_dates,
  DROP CHECK chk_bookings_amount;

ALTER TABLE bookings
  ADD COLUMN start_at    DATETIME(3)       NULL AFTER renter_id,
  ADD COLUMN end_at      DATETIME(3)       NULL AFTER start_at,
  ADD COLUMN rental_days SMALLINT UNSIGNED NULL AFTER end_at,
  ADD COLUMN expires_at  DATETIME(3)       NULL AFTER status;

UPDATE bookings
   SET start_at    = TIMESTAMP(start_date) - INTERVAL 345 MINUTE,
       end_at      = TIMESTAMP(end_date) + INTERVAL 1 DAY - INTERVAL 345 MINUTE,
       rental_days = DATEDIFF(end_date, start_date) + 1,
       expires_at  = IF(status = 'pending', TIMESTAMP(start_date) - INTERVAL 345 MINUTE, NULL);

-- New indexes first, so the equipment and renter foreign keys always have an index.
ALTER TABLE bookings
  ADD KEY idx_bookings_equipment_period (equipment_id, status, start_at, end_at),
  ADD KEY idx_bookings_renter_period (renter_id, status, start_at),
  ADD KEY idx_bookings_expiry (status, expires_at);

ALTER TABLE bookings
  DROP INDEX idx_bookings_equipment_schedule,
  DROP INDEX idx_bookings_renter,
  DROP COLUMN start_date,
  DROP COLUMN end_date,
  MODIFY start_at    DATETIME(3)       NOT NULL,
  MODIFY end_at      DATETIME(3)       NOT NULL,
  MODIFY rental_days SMALLINT UNSIGNED NOT NULL,
  ADD CONSTRAINT chk_bookings_period  CHECK (end_at > start_at),
  ADD CONSTRAINT chk_bookings_days    CHECK (rental_days >= 1 AND rental_days = CEIL(TIMESTAMPDIFF(SECOND, start_at, end_at) / 86400)),
  ADD CONSTRAINT chk_bookings_amount  CHECK (rental_amount = daily_rate * rental_days),
  ADD CONSTRAINT chk_bookings_expiry  CHECK (status <> 'pending' OR expires_at IS NOT NULL);
