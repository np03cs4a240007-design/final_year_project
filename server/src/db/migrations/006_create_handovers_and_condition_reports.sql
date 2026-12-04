-- QR pickup/return verification and condition evidence.
--
-- handover_tokens: the renter's QR code (and a short manual fallback code) for one stage.
--   Only SHA-256 hashes are stored, so a database leak does not reveal usable codes.
-- handover_events: the server-confirmed handover. UNIQUE (booking_id, stage) guarantees
--   a repeated scan cannot create a second pickup or return record.

CREATE TABLE handover_tokens (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id        BIGINT UNSIGNED NOT NULL,
  stage             ENUM('pickup', 'return') NOT NULL,
  token_hash        CHAR(64)        NOT NULL,
  manual_code_hash  CHAR(64)        NOT NULL,
  expires_at        DATETIME(3)     NOT NULL,
  used_at           DATETIME(3)     NULL,
  revoked_at        DATETIME(3)     NULL,
  created_at        DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_handover_tokens_token (token_hash),
  KEY idx_handover_tokens_booking (booking_id, stage),
  CONSTRAINT fk_handover_tokens_booking FOREIGN KEY (booking_id) REFERENCES bookings (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE handover_events (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id  BIGINT UNSIGNED NOT NULL,
  stage       ENUM('pickup', 'return') NOT NULL,
  token_id    BIGINT UNSIGNED NULL,
  verified_by BIGINT UNSIGNED NOT NULL,
  method      ENUM('qr_scan', 'manual_code') NOT NULL,
  note        VARCHAR(500)    NULL,
  verified_at DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_handover_events_booking_stage (booking_id, stage),
  CONSTRAINT fk_handover_events_booking  FOREIGN KEY (booking_id)  REFERENCES bookings (id),
  CONSTRAINT fk_handover_events_token    FOREIGN KEY (token_id)    REFERENCES handover_tokens (id),
  CONSTRAINT fk_handover_events_verifier FOREIGN KEY (verified_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Owner and renter can each submit one report per stage, so both views are kept.
-- checklist holds stage-specific yes/no items (powers on, accessories present, ...)
-- whose set varies by category; notes and photos carry the evidence.
CREATE TABLE condition_reports (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id      BIGINT UNSIGNED NOT NULL,
  stage           ENUM('pickup', 'return') NOT NULL,
  submitted_by    BIGINT UNSIGNED NOT NULL,
  condition_grade ENUM('excellent', 'good', 'fair', 'damaged', 'unusable') NOT NULL,
  checklist       JSON            NULL,
  notes           TEXT            NULL,
  created_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_condition_reports_submission (booking_id, stage, submitted_by),
  CONSTRAINT fk_condition_reports_booking   FOREIGN KEY (booking_id)   REFERENCES bookings (id),
  CONSTRAINT fk_condition_reports_submitter FOREIGN KEY (submitted_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE condition_report_photos (
  id                  BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  condition_report_id BIGINT UNSIGNED   NOT NULL,
  file_path           VARCHAR(255)      NOT NULL,
  caption             VARCHAR(255)      NULL,
  sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at          DATETIME(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_condition_report_photos_order (condition_report_id, sort_order),
  CONSTRAINT fk_condition_report_photos_report FOREIGN KEY (condition_report_id) REFERENCES condition_reports (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
