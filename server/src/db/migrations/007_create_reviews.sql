-- Reviews belong to a completed booking, which proves the rental took place.
-- direction tells who reviewed whom; the equipment and both users are reached through
-- the booking, so they are not duplicated here. At most one review per direction.

CREATE TABLE reviews (
  id          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  booking_id  BIGINT UNSIGNED  NOT NULL,
  reviewer_id BIGINT UNSIGNED  NOT NULL,
  direction   ENUM('renter_to_owner', 'owner_to_renter') NOT NULL,
  rating      TINYINT UNSIGNED NOT NULL,
  comment     VARCHAR(2000)    NULL,
  created_at  DATETIME(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_reviews_booking_direction (booking_id, direction),
  KEY idx_reviews_reviewer (reviewer_id),
  CONSTRAINT fk_reviews_booking  FOREIGN KEY (booking_id)  REFERENCES bookings (id),
  CONSTRAINT fk_reviews_reviewer FOREIGN KEY (reviewer_id) REFERENCES users (id),
  CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
