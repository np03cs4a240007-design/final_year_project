-- The pickup point and address agreed for a booking, copied from the listing when the owner
-- approves it (like the price snapshot). Later changes to the listing's pickup point do not
-- change what was agreed. Shown only to the booking's renter, owner and administrators, and
-- only while the booking is confirmed or later. NULL when the listing had no pickup point.

ALTER TABLE bookings
  ADD COLUMN pickup_latitude  DECIMAL(9, 6) NULL,
  ADD COLUMN pickup_longitude DECIMAL(9, 6) NULL,
  ADD COLUMN pickup_address   VARCHAR(255)  NULL,
  ADD CONSTRAINT chk_bookings_pickup_point CHECK (
    (pickup_latitude IS NULL AND pickup_longitude IS NULL)
    OR (pickup_latitude IS NOT NULL AND pickup_longitude IS NOT NULL
        AND pickup_latitude BETWEEN -90 AND 90 AND pickup_longitude BETWEEN -180 AND 180)
  );
