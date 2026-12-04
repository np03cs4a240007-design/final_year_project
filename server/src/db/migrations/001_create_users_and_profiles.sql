-- Users hold authentication and authorisation data only.
-- Personal/profile details live in user_profiles (1:1) so login queries stay small
-- and profile fields can change without touching credentials.

CREATE TABLE users (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email          VARCHAR(255)    NOT NULL,
  password_hash  VARCHAR(255)    NOT NULL,
  role           ENUM('renter', 'owner', 'admin') NOT NULL DEFAULT 'renter',
  account_status ENUM('active', 'suspended')      NOT NULL DEFAULT 'active',
  is_demo_data   TINYINT(1)      NOT NULL DEFAULT 0,
  last_login_at  DATETIME(3)     NULL,
  created_at     DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at     DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role_status (role, account_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE user_profiles (
  user_id      BIGINT UNSIGNED NOT NULL,
  full_name    VARCHAR(120)    NOT NULL,
  phone        VARCHAR(20)     NULL,
  city         VARCHAR(80)     NULL,
  address_line VARCHAR(255)    NULL,
  bio          VARCHAR(1000)   NULL,
  avatar_path  VARCHAR(255)    NULL,
  created_at   DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at   DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id),
  CONSTRAINT fk_user_profiles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
