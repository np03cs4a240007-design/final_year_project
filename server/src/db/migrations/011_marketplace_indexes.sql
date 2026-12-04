-- Module 3: indexes for the public marketplace.
-- Every public query filters on status = 'active', so each index starts with status.
--   newest first          -> (status, created_at)
--   price sort / range    -> (status, rental_rate)
--   condition filter      -> (status, condition_grade)
-- Category + price uses the existing idx_equipment_browse (status, category_id, rental_rate),
-- keyword relevance uses the existing FULLTEXT ft_equipment_search (title, description).

ALTER TABLE equipment
  ADD KEY idx_equipment_status_created (status, created_at),
  ADD KEY idx_equipment_status_rate (status, rental_rate),
  ADD KEY idx_equipment_status_condition (status, condition_grade);
