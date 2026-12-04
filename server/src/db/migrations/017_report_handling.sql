-- Module 9: problem reports and their handling by administrators.
--
-- Replaces the placeholder tables from migration 008. No application code ever wrote to
-- them. report_responses (open-ended replies between parties) is dropped: the approved scope
-- is administrator review with recorded actions, not a messaging or dispute system.
--
-- user_reports: one report by a renter or owner about ONE target:
--   booking    a booking they are part of (the other party is stored as the related user)
--   equipment  a listing (its owner is stored as the related user)
--   user       a person they have a booking with
--   status: open -> under_review -> resolved | dismissed; closed reports can be reopened
--   (back to under_review). resolution_note, resolved_by and resolved_at are set exactly
--   while a report is resolved or dismissed.
-- report_events: every status change or note by an administrator, append-only.
-- There is no automated resolution: administrators decide and act through the normal tools
-- (suspend a listing or account, cancel a booking, record a payment outcome).

DROP TABLE report_responses;
DROP TABLE user_reports;

CREATE TABLE user_reports (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reporter_id      BIGINT UNSIGNED NOT NULL,
  target_type      ENUM('booking', 'equipment', 'user') NOT NULL,
  booking_id       BIGINT UNSIGNED NULL,
  equipment_id     BIGINT UNSIGNED NULL,
  reported_user_id BIGINT UNSIGNED NULL,
  category         ENUM('damage', 'no_show', 'late_return', 'misleading_listing',
                        'payment_issue', 'conduct', 'other') NOT NULL,
  description      TEXT            NOT NULL,
  status           ENUM('open', 'under_review', 'resolved', 'dismissed') NOT NULL DEFAULT 'open',
  resolution_note  VARCHAR(1000)   NULL,
  resolved_by      BIGINT UNSIGNED NULL,
  resolved_at      DATETIME(3)     NULL,
  created_at       DATETIME(3)     NOT NULL,
  updated_at       DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_user_reports_status (status, created_at),
  KEY idx_user_reports_reporter (reporter_id, created_at),
  KEY idx_user_reports_reported_user (reported_user_id, status),
  CONSTRAINT fk_user_reports_reporter      FOREIGN KEY (reporter_id)      REFERENCES users (id),
  CONSTRAINT fk_user_reports_booking       FOREIGN KEY (booking_id)       REFERENCES bookings (id),
  CONSTRAINT fk_user_reports_equipment     FOREIGN KEY (equipment_id)     REFERENCES equipment (id),
  CONSTRAINT fk_user_reports_reported_user FOREIGN KEY (reported_user_id) REFERENCES users (id),
  CONSTRAINT fk_user_reports_resolver      FOREIGN KEY (resolved_by)      REFERENCES users (id),
  CONSTRAINT chk_user_reports_target CHECK (
    (target_type <> 'booking' OR booking_id IS NOT NULL)
    AND (target_type <> 'equipment' OR equipment_id IS NOT NULL)
    AND (target_type <> 'user' OR reported_user_id IS NOT NULL)),
  CONSTRAINT chk_user_reports_not_self CHECK (reported_user_id IS NULL OR reported_user_id <> reporter_id),
  CONSTRAINT chk_user_reports_description CHECK (CHAR_LENGTH(description) BETWEEN 20 AND 4000),
  CONSTRAINT chk_user_reports_closed CHECK (
    (status IN ('resolved', 'dismissed'))
      = (resolution_note IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE report_events (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id   BIGINT UNSIGNED NOT NULL,
  admin_id    BIGINT UNSIGNED NOT NULL,
  from_status ENUM('open', 'under_review', 'resolved', 'dismissed') NOT NULL,
  to_status   ENUM('open', 'under_review', 'resolved', 'dismissed') NOT NULL,
  note        VARCHAR(1000)   NOT NULL,
  created_at  DATETIME(3)     NOT NULL,
  PRIMARY KEY (id),
  KEY idx_report_events_report (report_id, created_at),
  CONSTRAINT fk_report_events_report FOREIGN KEY (report_id) REFERENCES user_reports (id),
  CONSTRAINT fk_report_events_admin  FOREIGN KEY (admin_id)  REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
