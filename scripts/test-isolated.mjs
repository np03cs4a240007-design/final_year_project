// Runs the backend tests against a dedicated, freshly migrated test database.
//   npm run test:isolated            uses equipshare_test
//   TEST_DB_NAME=my_test npm run test:isolated
// The database is dropped, recreated and migrated from scratch first (which also proves the
// migrations apply to an empty database), so the development data is never touched.
// The MySQL user in server/.env needs ALL PRIVILEGES on the test database (see README).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');
const testDb = process.env.TEST_DB_NAME ?? 'equipshare_test';

if (!/^[A-Za-z0-9_]+_test$/.test(testDb)) {
  console.error(`Refusing to use "${testDb}": the test database name must end in _test.`);
  process.exit(1);
}
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run tests with NODE_ENV=production.');
  process.exit(1);
}

const env = { ...process.env, DB_NAME: testDb, NODE_ENV: 'test' };
function run(label, args) {
  console.log(`\n> ${label}`);
  const result = spawnSync(process.execPath, args, { cwd: serverDir, env, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(`Resetting and migrating ${testDb}`, ['src/db/cli/reset.js', '--yes']);
run(`Running backend tests on ${testDb}`, ['--test', '--test-timeout=60000']);
