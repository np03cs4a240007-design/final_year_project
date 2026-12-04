// Usage: npm run db:reset -- --yes
// Drops the development database, recreates it and applies all migrations from scratch.
// This is how "migrations apply cleanly from an empty database" is verified.
import { env } from '../../config/env.js';
import { dropDatabase, runMigrations } from '../migrator.js';

if (env.isProduction) {
  console.error('Refusing to reset the database when NODE_ENV=production.');
  process.exit(1);
}

if (!process.argv.includes('--yes')) {
  console.error(`This permanently deletes every table and row in "${env.db.name}".`);
  console.error('Run again with confirmation: npm run db:reset -- --yes');
  process.exit(1);
}

try {
  console.log(`Dropping database "${env.db.name}" ...`);
  await dropDatabase();
  await runMigrations();
} catch (error) {
  console.error(`Reset failed: ${error.message}`);
  process.exitCode = 1;
}
