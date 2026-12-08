// Rating aggregates, always computed from stored, published reviews. No review means no
// average (null), never a default or placeholder score.

// SELECT expressions for one listing's equipment rating, for queries with alias `e`.
export const LISTING_RATING_SQL = `
  (SELECT AVG(r.rating) FROM reviews r WHERE r.equipment_id = e.id AND r.subject = 'equipment' AND r.status = 'published') AS rating_average,
  (SELECT COUNT(*) FROM reviews r WHERE r.equipment_id = e.id AND r.subject = 'equipment' AND r.status = 'published') AS rating_count`;

// { average: '4.3' | null, count } from SQL AVG/COUNT values.
export function ratingFrom(average, count) {
  const n = Number(count ?? 0);
  return { average: n > 0 ? Number(average).toFixed(1) : null, count: n };
}

// Average, count and the 1-5 distribution for one subject of a listing or an owner.
export async function ratingSummary(db, { equipmentId = null, ownerId = null, subject }) {
  const column = equipmentId !== null ? 'equipment_id' : 'owner_id';
  const [rows] = await db.query(
    `SELECT rating, COUNT(*) AS n FROM reviews WHERE ${column} = ? AND subject = ? AND status = 'published' GROUP BY rating`,
    [equipmentId ?? ownerId, subject],
  );
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let sum = 0;
  for (const row of rows) {
    distribution[row.rating] = Number(row.n);
    total += Number(row.n);
    sum += row.rating * Number(row.n);
  }
  return { ...ratingFrom(total ? sum / total : null, total), distribution };
}
