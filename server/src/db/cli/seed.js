// Usage: npm run db:seed
// Inserts optional DEVELOPMENT demo data. Never runs in production.
import { env } from '../../config/env.js';
import { pool } from '../pool.js';
import { runDevSeed } from '../seeds/dev-seed.js';

if (env.isProduction) {
  console.error('Refusing to insert demo data when NODE_ENV=production.');
  process.exit(1);
}

try {
  await runDevSeed(pool);
} catch (error) {
  console.error(`Seeding failed: ${error.message}`);
  if (error.code === 'ER_NO_SUCH_TABLE') console.error('Run `npm run db:migrate` first.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
