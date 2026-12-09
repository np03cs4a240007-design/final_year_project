import { pool } from '../db/pool.js';

export async function listActiveCategories() {
  const [rows] = await pool.query(
    'SELECT id, name, slug, description FROM categories WHERE is_active = 1 ORDER BY sort_order, name',
  );
  return rows.map((row) => ({ id: row.id, name: row.name, slug: row.slug, description: row.description }));
}
