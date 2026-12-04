import { setTimeout as sleep } from 'node:timers/promises';
import { pool } from './pool.js';

const MAX_ATTEMPTS = 3;

// Runs `work(conn)` inside a transaction on one pooled connection.
// Commits if it resolves, rolls back if it throws, and always releases the connection.
//
// Under concurrent load InnoDB may choose this transaction as a deadlock victim
// (ER_LOCK_DEADLOCK). InnoDB has then already rolled the whole transaction back, so the
// work is retried from the start, up to MAX_ATTEMPTS times with a short random delay.
// `work` must therefore only touch the database (no files, emails or other side effects).
export async function withTransaction(work) {
  for (let attempt = 1; ; attempt += 1) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await work(conn);
      await conn.commit();
      return result;
    } catch (error) {
      await conn.rollback().catch(() => {});
      if (error.code === 'ER_LOCK_DEADLOCK' && attempt < MAX_ATTEMPTS) {
        await sleep(10 * attempt + Math.floor(Math.random() * 25));
        continue;
      }
      throw error;
    } finally {
      conn.release();
    }
  }
}
