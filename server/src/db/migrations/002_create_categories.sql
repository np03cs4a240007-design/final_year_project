-- Equipment categories are reference data that the application needs in every
-- environment, so the initial set is created here rather than in the demo seed.

CREATE TABLE categories (
  id          BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  name        VARCHAR(80)       NOT NULL,
  slug        VARCHAR(80)       NOT NULL,
  description VARCHAR(255)      NULL,
  is_active   TINYINT(1)        NOT NULL DEFAULT 1,
  sort_order  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at  DATETIME(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_name (name),
  UNIQUE KEY uq_categories_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO categories (name, slug, description, sort_order) VALUES
  ('Power tools',            'power-tools',            'Drills, grinders, saws and other powered hand tools.',          10),
  ('Construction equipment', 'construction-equipment', 'Mixers, scaffolding, compactors and site equipment.',           20),
  ('Photography gear',       'photography-gear',       'Cameras, lenses, lighting and support equipment.',              30),
  ('Audio equipment',        'audio-equipment',        'PA systems, microphones, recorders and mixers.',                40),
  ('Outdoor equipment',      'outdoor-equipment',      'Tents, camping, trekking and outdoor event equipment.',         50);
