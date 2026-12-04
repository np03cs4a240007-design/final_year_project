-- Module 7: before-pickup and after-return condition records.
--
-- Replaces the placeholder condition tables from migration 006. No application code ever
-- wrote to them; they could not show who reported (renter or owner), which item, the
-- booking status at the time, corrections, or the stored file's integrity.
--
-- RULES (enforced by services/condition.service.js; see docs/api.md "Condition reports")
--   - The booking's renter and the listing owner may each submit ONE report per stage:
--     'pickup' (before pickup) and 'return' (after return). Administrators can only read.
--   - The stage must be open: pickup while the pickup window is open (and briefly after the
--     QR pickup), return while the item is out (and for a while after the QR return).
--   - Submitted reports and photos are never updated or deleted by the application. The only
--     permitted correction is an appended amendment by the same person in the same window;
--     the original stays as it was. Every row is therefore its own audit trail.
--   - A report is a record of what someone observed. It is not proof of who caused damage.

DROP TABLE condition_report_photos;
DROP TABLE condition_reports;

CREATE TABLE condition_reports (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id      BIGINT UNSIGNED NOT NULL,
  equipment_id    BIGINT UNSIGNED NOT NULL,
  stage           ENUM('pickup', 'return') NOT NULL,
  submitted_by    BIGINT UNSIGNED NOT NULL,
  submitter_role  ENUM('renter', 'owner') NOT NULL,
  condition_grade ENUM('excellent', 'good', 'fair', 'damaged', 'unusable') NOT NULL,
  notes           TEXT            NOT NULL,
  booking_status  ENUM('approved', 'active', 'returned', 'completed') NOT NULL,
  created_at      DATETIME(3)     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_condition_reports_submission (booking_id, stage, submitted_by),
  KEY idx_condition_reports_equipment (equipment_id, created_at),
  CONSTRAINT fk_condition_reports_booking   FOREIGN KEY (booking_id)   REFERENCES bookings (id),
  CONSTRAINT fk_condition_reports_equipment FOREIGN KEY (equipment_id) REFERENCES equipment (id),
  CONSTRAINT fk_condition_reports_submitter FOREIGN KEY (submitted_by) REFERENCES users (id),
  CONSTRAINT chk_condition_reports_notes    CHECK (CHAR_LENGTH(notes) BETWEEN 10 AND 2000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE condition_report_amendments (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id  BIGINT UNSIGNED NOT NULL,
  author_id  BIGINT UNSIGNED NOT NULL,
  note       VARCHAR(1000)   NOT NULL,
  created_at DATETIME(3)     NOT NULL,
  PRIMARY KEY (id),
  KEY idx_condition_report_amendments_report (report_id, created_at),
  CONSTRAINT fk_condition_report_amendments_report FOREIGN KEY (report_id) REFERENCES condition_reports (id),
  CONSTRAINT fk_condition_report_amendments_author FOREIGN KEY (author_id) REFERENCES users (id),
  CONSTRAINT chk_condition_report_amendments_note  CHECK (CHAR_LENGTH(note) BETWEEN 5 AND 1000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- storage_key is the path inside PRIVATE_UPLOAD_DIR and is never sent to clients.
-- sha256 is the hash of the stored bytes, so anyone shown a photo can check it is unchanged.
CREATE TABLE condition_report_photos (
  id           BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  report_id    BIGINT UNSIGNED   NOT NULL,
  amendment_id BIGINT UNSIGNED   NULL,
  storage_key  VARCHAR(255)      NOT NULL,
  mime_type    ENUM('image/jpeg', 'image/png', 'image/webp') NOT NULL,
  size_bytes   INT UNSIGNED      NOT NULL,
  width        SMALLINT UNSIGNED NOT NULL,
  height       SMALLINT UNSIGNED NOT NULL,
  sha256       CHAR(64)          NOT NULL,
  sort_order   SMALLINT UNSIGNED NOT NULL,
  created_at   DATETIME(3)       NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_condition_report_photos_key (storage_key),
  KEY idx_condition_report_photos_report (report_id, sort_order),
  CONSTRAINT fk_condition_report_photos_report    FOREIGN KEY (report_id)    REFERENCES condition_reports (id),
  CONSTRAINT fk_condition_report_photos_amendment FOREIGN KEY (amendment_id) REFERENCES condition_report_amendments (id),
  CONSTRAINT chk_condition_report_photos_size     CHECK (size_bytes > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
