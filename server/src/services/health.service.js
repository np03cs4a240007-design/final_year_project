import { pool } from '../db/pool.js';
import { listMigrationFiles } from '../db/migrator.js';

// Developer-facing hints for the most common local setup failures.
const HINTS = {
  ECONNREFUSED: 'MySQL is not running or not listening on DB_HOST:DB_PORT.',
  ENOTFOUND: 'DB_HOST could not be resolved.',
  ER_ACCESS_DENIED_ERROR: 'MySQL rejected DB_USER / DB_PASSWORD.',
  ER_BAD_DB_ERROR: 'The database does not exist yet. Run `npm run db:migrate`.',
};

async function countMigrations() {
  const files = await listMigrationFiles();
  try {
    const [rows] = await pool.query('SELECT version FROM schema_migrations');
    const applied = new Set(rows.map((row) => row.version));
    return { applied: applied.size, pending: files.filter((file) => !applied.has(file)).length };
  } catch (error) {
    if (error.code === 'ER_NO_SUCH_TABLE') return { applied: 0, pending: files.length };
    throw error;
  }
}

export async function checkDatabase() {
  const started = performance.now();
  try {
    await pool.query('SELECT 1');
    const latencyMs = Math.round(performance.now() - started);
    const migrations = await countMigrations();
    return {
      status: 'ok',
      latencyMs,
      migrations,
      hint: migrations.pending > 0 ? 'Pending migrations. Run `npm run db:migrate`.' : undefined,
    };
  } catch (error) {
    return {
      status: 'unavailable',
      code: error.code ?? 'UNKNOWN',
      hint: HINTS[error.code] ?? 'Check the server log for details.',
    };
  }
}
