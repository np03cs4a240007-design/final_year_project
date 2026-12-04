-- Problem reports filed by users, responses to them, and the administrator audit log.

CREATE TABLE user_reports (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reporter_id      BIGINT UNSIGNED NOT NULL,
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
  created_at       DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at       DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_user_reports_status (status, created_at),
  CONSTRAINT fk_user_reports_reporter      FOREIGN KEY (reporter_id)      REFERENCES users (id),
  CONSTRAINT fk_user_reports_booking       FOREIGN KEY (booking_id)       REFERENCES bookings (id),
  CONSTRAINT fk_user_reports_equipment     FOREIGN KEY (equipment_id)     REFERENCES equipment (id),
  CONSTRAINT fk_user_reports_reported_user FOREIGN KEY (reported_user_id) REFERENCES users (id),
  CONSTRAINT fk_user_reports_resolver      FOREIGN KEY (resolved_by)      REFERENCES users (id),
  CONSTRAINT chk_user_reports_target   CHECK (booking_id IS NOT NULL OR equipment_id IS NOT NULL OR reported_user_id IS NOT NULL),
  CONSTRAINT chk_user_reports_resolved CHECK (status NOT IN ('resolved', 'dismissed') OR resolved_at IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Replies on a report from the other party, the reporter or an administrator.
CREATE TABLE report_responses (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id  BIGINT UNSIGNED NOT NULL,
  author_id  BIGINT UNSIGNED NOT NULL,
  message    VARCHAR(2000)   NOT NULL,
  created_at DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_report_responses_report (report_id, created_at),
  CONSTRAINT fk_report_responses_report FOREIGN KEY (report_id) REFERENCES user_reports (id) ON DELETE CASCADE,
  CONSTRAINT fk_report_responses_author FOREIGN KEY (author_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Append-only log of consequential administrator actions (suspend user, deactivate
-- listing, resolve report...). target_type + target_id identify the affected row;
-- details holds before/after values relevant to the action.
CREATE TABLE admin_audit_logs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id    BIGINT UNSIGNED NOT NULL,
  action      VARCHAR(64)     NOT NULL,
  target_type ENUM('user', 'equipment', 'booking', 'user_report', 'payment_record', 'review') NOT NULL,
  target_id   BIGINT UNSIGNED NOT NULL,
  reason      VARCHAR(500)    NULL,
  details     JSON            NULL,
  created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_admin_audit_logs_target (target_type, target_id),
  KEY idx_admin_audit_logs_admin (admin_id, created_at),
  CONSTRAINT fk_admin_audit_logs_admin FOREIGN KEY (admin_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
