-- Module 8: ratings, reviews and rental reputation.
--
-- Replaces the placeholder reviews table from migration 007. No application code ever
-- wrote to it; it had no review subject, equipment link, or moderation state.
--
-- MODEL (enforced by services/review.service.js; see docs/api.md "Reviews")
--   - Only the renter of a COMPLETED booking reviews, within REVIEW_WINDOW_DAYS of completion.
--   - Two review types per booking: 'equipment' (the item rented) and 'owner' (the person
--     who rented it out). Each has its own 1-5 rating and optional comment, at most once.
--   - equipment_id and owner_id are copied from the booking so averages can be computed
--     with an index; a listing's owner never changes, so they cannot drift.
--   - Ratings and comments are never edited or deleted. Administrators may hide a review
--     (and restore it) with a reason; every such action is in review_moderation_events
--     and admin_audit_logs. Hidden reviews are excluded from public lists and averages.

DROP TABLE reviews;

CREATE TABLE reviews (
  id           BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  booking_id   BIGINT UNSIGNED  NOT NULL,
  equipment_id BIGINT UNSIGNED  NOT NULL,
  owner_id     BIGINT UNSIGNED  NOT NULL,
  reviewer_id  BIGINT UNSIGNED  NOT NULL,
  subject      ENUM('equipment', 'owner') NOT NULL,
  rating       TINYINT UNSIGNED NOT NULL,
  comment      VARCHAR(2000)    NULL,
  status       ENUM('published', 'hidden') NOT NULL DEFAULT 'published',
  created_at   DATETIME(3)      NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reviews_booking_subject (booking_id, reviewer_id, subject),
  KEY idx_reviews_equipment (equipment_id, subject, status, created_at),
  KEY idx_reviews_owner (owner_id, subject, status),
  KEY idx_reviews_status (status, created_at),
  CONSTRAINT fk_reviews_booking   FOREIGN KEY (booking_id)   REFERENCES bookings (id),
  CONSTRAINT fk_reviews_equipment FOREIGN KEY (equipment_id) REFERENCES equipment (id),
  CONSTRAINT fk_reviews_owner     FOREIGN KEY (owner_id)     REFERENCES users (id),
  CONSTRAINT fk_reviews_reviewer  FOREIGN KEY (reviewer_id)  REFERENCES users (id),
  CONSTRAINT chk_reviews_rating   CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT chk_reviews_not_self CHECK (reviewer_id <> owner_id),
  CONSTRAINT chk_reviews_comment  CHECK (comment IS NULL OR CHAR_LENGTH(comment) BETWEEN 1 AND 2000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE review_moderation_events (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  review_id   BIGINT UNSIGNED NOT NULL,
  admin_id    BIGINT UNSIGNED NOT NULL,
  action      ENUM('hide', 'restore') NOT NULL,
  from_status ENUM('published', 'hidden') NOT NULL,
  to_status   ENUM('published', 'hidden') NOT NULL,
  reason      VARCHAR(500)    NOT NULL,
  created_at  DATETIME(3)     NOT NULL,
  PRIMARY KEY (id),
  KEY idx_review_moderation_review (review_id, created_at),
  CONSTRAINT fk_review_moderation_review FOREIGN KEY (review_id) REFERENCES reviews (id),
  CONSTRAINT fk_review_moderation_admin  FOREIGN KEY (admin_id)  REFERENCES users (id),
  CONSTRAINT chk_review_moderation_change CHECK (from_status <> to_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
