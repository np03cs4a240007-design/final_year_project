import { listActiveCategories } from '../services/category.service.js';

// GET /api/categories
export async function listCategories(req, res) {
  res.json({ categories: await listActiveCategories() });
}
