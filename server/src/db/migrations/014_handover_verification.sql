-- Module 6: QR pickup and return verification.
--
-- Replaces the placeholder handover tables from migration 006. No application code ever
-- wrote to them; they lacked the issuing renter, the equipment, attempt counting and a
-- record of rejected attempts.
--
-- WHO DOES WHAT
--   The renter, signed in, asks the server for a code for the next stage (pickup while the
--   booking is approved, return while it is active). The server picks the stage.
--   The listing owner, signed in, scans the QR code (or types the manual code). The server
--   checks the owner's relationship to the booking, the booking status, the time window
--   and the token, then records the event with its own clock.
--
-- handover_tokens: one short-lived, single-use code per request. Only hashes are stored:
--   token_hash        SHA-256 of the 256-bit random QR token
--   manual_code_hash  HMAC-SHA256 (server secret) of the 8-character manual code
--   A new code revokes the previous unused one; 5 wrong manual codes revoke it too.
-- handover_events: the verified pickup and return. Rows are only ever inserted.
--   UNIQUE (booking_id, stage) and UNIQUE (token_id) make a second pickup or return for a
--   booking, or a second use of a token, impossible even if application checks were bypassed.
-- handover_rejections: append-only log of refused attempts (never the token itself).

DROP TABLE handover_events;
DROP TABLE handover_tokens;

CREATE TABLE handover_tokens (
  id               BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  booking_id       BIGINT UNSIGNED  NOT NULL,
  stage            ENUM('pickup', 'return') NOT NULL,
  issued_to        BIGINT UNSIGNED  NOT NULL,
  token_hash       CHAR(64)         NOT NULL,
  manual_code_hash CHAR(64)         NOT NULL,
  expires_at       DATETIME(3)      NOT NULL,
  failed_attempts  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  used_at          DATETIME(3)      NULL,
  revoked_at       DATETIME(3)      NULL,
  revoke_reason    ENUM('replaced', 'too_many_attempts', 'stage_completed') NULL,
  created_at       DATETIME(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_handover_tokens_token (token_hash),
  KEY idx_handover_tokens_booking (booking_id, stage, used_at, revoked_at),
  CONSTRAINT fk_handover_tokens_booking FOREIGN KEY (booking_id) REFERENCES bookings (id),
  CONSTRAINT fk_handover_tokens_issued_to FOREIGN KEY (issued_to) REFERENCES users (id),
  CONSTRAINT chk_handover_tokens_expiry CHECK (expires_at > created_at),
  CONSTRAINT chk_handover_tokens_revoked CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL)),
  CONSTRAINT chk_handover_tokens_final CHECK (used_at IS NULL OR revoked_at IS NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE handover_events (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id   BIGINT UNSIGNED NOT NULL,
  equipment_id BIGINT UNSIGNED NOT NULL,
  stage        ENUM('pickup', 'return') NOT NULL,
  token_id     BIGINT UNSIGNED NOT NULL,
  presented_by BIGINT UNSIGNED NOT NULL,
  verified_by  BIGINT UNSIGNED NOT NULL,
  method       ENUM('qr_scan', 'manual_code') NOT NULL,
  scheduled_at DATETIME(3)     NOT NULL,
  verified_at  DATETIME(3)     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_handover_events_booking_stage (booking_id, stage),
  UNIQUE KEY uq_handover_events_token (token_id),
  KEY idx_handover_events_equipment (equipment_id, verified_at),
  CONSTRAINT fk_handover_events_booking   FOREIGN KEY (booking_id)   REFERENCES bookings (id),
  CONSTRAINT fk_handover_events_equipment FOREIGN KEY (equipment_id) REFERENCES equipment (id),
  CONSTRAINT fk_handover_events_token     FOREIGN KEY (token_id)     REFERENCES handover_tokens (id),
  CONSTRAINT fk_handover_events_presenter FOREIGN KEY (presented_by) REFERENCES users (id),
  CONSTRAINT fk_handover_events_verifier  FOREIGN KEY (verified_by)  REFERENCES users (id),
  CONSTRAINT chk_handover_events_parties  CHECK (presented_by <> verified_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE handover_rejections (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id   BIGINT UNSIGNED NULL,
  token_id     BIGINT UNSIGNED NULL,
  attempted_by BIGINT UNSIGNED NOT NULL,
  method       ENUM('qr_scan', 'manual_code') NOT NULL,
  reason_code  VARCHAR(40)     NOT NULL,
  created_at   DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_handover_rejections_booking (booking_id, created_at),
  KEY idx_handover_rejections_user (attempted_by, created_at),
  CONSTRAINT fk_handover_rejections_booking FOREIGN KEY (booking_id)   REFERENCES bookings (id),
  CONSTRAINT fk_handover_rejections_token   FOREIGN KEY (token_id)     REFERENCES handover_tokens (id),
  CONSTRAINT fk_handover_rejections_user    FOREIGN KEY (attempted_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
