-- Map and nearby search: the pickup point of a listing.
--
-- pickup_latitude / pickup_longitude / pickup_address are the EXACT pickup details. They are
-- private: shown to the owner, administrators, and the two parties of a confirmed booking.
-- They stay NULL until the owner sets them; coordinates are never guessed from the city.
--
-- approx_latitude / approx_longitude are what everyone else sees, and what distances are
-- calculated from. They are derived by the database (not written by the application) as the
-- centre of the 0.01 x 0.01 degree cell holding the pickup point: about 1.1 km by 1 km in
-- Nepal, so the public point is at most ~800 m from the real one and never reveals it. Since
-- distances use the same approximate point, many searches from different places cannot be
-- combined to work out the exact location either.

ALTER TABLE equipment
  ADD COLUMN pickup_latitude  DECIMAL(9, 6) NULL AFTER pickup_instructions,
  ADD COLUMN pickup_longitude DECIMAL(9, 6) NULL AFTER pickup_latitude,
  ADD COLUMN pickup_address   VARCHAR(255)  NULL AFTER pickup_longitude,
  ADD COLUMN approx_latitude  DECIMAL(7, 4)
    AS (FLOOR(pickup_latitude * 100) / 100 + 0.005) STORED AFTER pickup_address,
  ADD COLUMN approx_longitude DECIMAL(7, 4)
    AS (FLOOR(pickup_longitude * 100) / 100 + 0.005) STORED AFTER approx_latitude,
  -- Both or neither. (A CHECK passes when it evaluates to NULL, hence the explicit IS NOT NULLs.)
  ADD CONSTRAINT chk_equipment_pickup_point CHECK (
    (pickup_latitude IS NULL AND pickup_longitude IS NULL)
    OR (pickup_latitude IS NOT NULL AND pickup_longitude IS NOT NULL
        AND pickup_latitude BETWEEN -90 AND 90 AND pickup_longitude BETWEEN -180 AND 180)
  ),
  -- Nearby search: bounding-box prefilter on the public point of active listings.
  ADD KEY idx_equipment_status_approx (status, approx_latitude, approx_longitude);
