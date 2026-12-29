// Checks on the migration files themselves (no database needed).
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { checksum, listMigrationFiles, migrationsDir } from '../src/db/migrator.js';

test('every file in the migrations folder follows the NNN_description.sql naming rule', async () => {
  const all = (await readdir(migrationsDir)).filter((file) => file.endsWith('.sql'));
  const valid = await listMigrationFiles();
  assert.deepEqual(valid, [...all].sort());
});

test('migration version numbers are unique', async () => {
  const numbers = (await listMigrationFiles()).map((file) => file.slice(0, 3));
  assert.equal(new Set(numbers).size, numbers.length);
});

test('checksums ignore Windows vs Unix line endings', () => {
  assert.equal(checksum('SELECT 1;\r\nSELECT 2;\r\n'), checksum('SELECT 1;\nSELECT 2;\n'));
});
