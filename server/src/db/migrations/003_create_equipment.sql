-- Equipment listings and their 1:N detail tables.
-- status: draft (owner preparing), active (bookable), inactive (owner paused),
--         suspended (set by an administrator; the owner cannot reactivate it).

CREATE TABLE equipment (
  id                  BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  owner_id            BIGINT UNSIGNED   NOT NULL,
  category_id         BIGINT UNSIGNED   NOT NULL,
  title               VARCHAR(150)      NOT NULL,
  description         TEXT              NOT NULL,
  brand               VARCHAR(80)       NULL,
  model               VARCHAR(80)       NULL,
  condition_grade     ENUM('new', 'excellent', 'good', 'fair') NOT NULL,
  daily_rate          DECIMAL(10, 2)    NOT NULL,
  deposit_amount      DECIMAL(10, 2)    NOT NULL DEFAULT 0.00,
  min_rental_days     SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  max_rental_days     SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  location_city       VARCHAR(80)       NOT NULL,
  location_area       VARCHAR(120)      NULL,
  pickup_instructions VARCHAR(1000)     NULL,
  status              ENUM('draft', 'active', 'inactive', 'suspended') NOT NULL DEFAULT 'draft',
  is_demo_data        TINYINT(1)        NOT NULL DEFAULT 0,
  created_at          DATETIME(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_equipment_owner (owner_id, status),
  KEY idx_equipment_browse (status, category_id, daily_rate),
  KEY idx_equipment_city (status, location_city),
  FULLTEXT KEY ft_equipment_search (title, description),
  CONSTRAINT fk_equipment_owner    FOREIGN KEY (owner_id)    REFERENCES users (id),
  CONSTRAINT fk_equipment_category FOREIGN KEY (category_id) REFERENCES categories (id),
  CONSTRAINT chk_equipment_daily_rate  CHECK (daily_rate > 0),
  CONSTRAINT chk_equipment_deposit     CHECK (deposit_amount >= 0),
  CONSTRAINT chk_equipment_rental_days CHECK (min_rental_days >= 1 AND max_rental_days >= min_rental_days)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Image files are stored on disk (server/uploads); only the relative path is stored here.
CREATE TABLE equipment_images (
  id           BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED   NOT NULL,
  file_path    VARCHAR(255)      NOT NULL,
  alt_text     VARCHAR(255)      NULL,
  sort_order   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at   DATETIME(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_equipment_images_order (equipment_id, sort_order),
  CONSTRAINT fk_equipment_images_equipment FOREIGN KEY (equipment_id) REFERENCES equipment (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Specifications vary by category (wattage, sensor size, capacity...), so they are
-- name/value rows rather than dozens of mostly-empty columns on equipment.
CREATE TABLE equipment_specifications (
  id           BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED   NOT NULL,
  spec_name    VARCHAR(80)       NOT NULL,
  spec_value   VARCHAR(255)      NOT NULL,
  sort_order   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_equipment_specifications_name (equipment_id, spec_name),
  CONSTRAINT fk_equipment_specifications_equipment FOREIGN KEY (equipment_id) REFERENCES equipment (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Periods the OWNER marks unavailable (servicing, personal use).
-- Booked periods are NOT copied here: availability = blocked dates + active bookings.
CREATE TABLE equipment_blocked_dates (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED NOT NULL,
  start_date   DATE            NOT NULL,
  end_date     DATE            NOT NULL,
  reason       VARCHAR(255)    NULL,
  created_by   BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_equipment_blocked_dates_range (equipment_id, start_date, end_date),
  CONSTRAINT fk_equipment_blocked_dates_equipment FOREIGN KEY (equipment_id) REFERENCES equipment (id) ON DELETE CASCADE,
  CONSTRAINT fk_equipment_blocked_dates_creator   FOREIGN KEY (created_by)   REFERENCES users (id),
  CONSTRAINT chk_equipment_blocked_dates_range CHECK (end_date >= start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
