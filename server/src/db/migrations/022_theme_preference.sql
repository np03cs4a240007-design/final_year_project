-- Interface theme chosen by the user: follow the device ('system'), or always 'light' / 'dark'.
-- Stored with the profile so the same choice applies on every device the user signs in from.

ALTER TABLE user_profiles
  ADD COLUMN theme_preference ENUM('system', 'light', 'dark') NOT NULL DEFAULT 'system' AFTER avatar_path;
