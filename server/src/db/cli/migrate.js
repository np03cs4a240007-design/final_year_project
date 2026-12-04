// Usage: npm run db:migrate        apply pending migrations (creates the database if missing)
//        npm run db:status         list migrations and whether each is applied
import { getMigrationStatus, runMigrations } from '../migrator.js';

try {
  if (process.argv.includes('--status')) {
    const status = await getMigrationStatus();
    for (const { version, applied } of status) {
      console.log(`${applied ? '[applied]' : '[pending]'} ${version}`);
    }
  } else {
    await runMigrations();
  }
} catch (error) {
  console.error(`Migration failed: ${error.message}`);
  process.exitCode = 1;
}
