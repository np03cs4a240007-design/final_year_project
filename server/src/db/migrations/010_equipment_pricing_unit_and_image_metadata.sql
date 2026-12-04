-- Module 2: explicit pricing unit and photo metadata.
--
-- equipment.daily_rate becomes rental_rate + pricing_unit, so the unit is stored with the
-- price instead of being implied by a column name. Only 'day' is offered for now because
-- bookings are charged per day; another unit needs a new migration and booking logic.
-- (bookings.daily_rate stays as is: it is the per-day snapshot taken at booking time.)

ALTER TABLE equipment DROP CHECK chk_equipment_daily_rate;
ALTER TABLE equipment RENAME COLUMN daily_rate TO rental_rate;
ALTER TABLE equipment
  ADD COLUMN pricing_unit ENUM('day') NOT NULL DEFAULT 'day' AFTER rental_rate,
  ADD CONSTRAINT chk_equipment_rental_rate CHECK (rental_rate > 0);

-- The server detects the real image type from the file bytes and records it here,
-- together with the stored size. file_path values are random, so they are unique.
ALTER TABLE equipment_images
  ADD COLUMN mime_type ENUM('image/jpeg', 'image/png', 'image/webp') NOT NULL AFTER file_path,
  ADD COLUMN file_size_bytes INT UNSIGNED NOT NULL AFTER mime_type,
  ADD UNIQUE KEY uq_equipment_images_path (file_path);
