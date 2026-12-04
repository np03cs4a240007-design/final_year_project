// Minimal, explainable migration runner.
// - Migrations are plain .sql files in db/migrations named NNN_description.sql.
// - They run in filename order and each applied file is recorded in schema_migrations.
// - A checksum detects edits to an already-applied migration; create a new file instead.
// Note: MySQL DDL statements auto-commit, so a failed migration may leave partial
// tables behind. In development, fix the file and run `npm run db:reset -- --yes`.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from '../config/env.js';
import { connectionOptions } from './pool.js';

export const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const MIGRATION_FILE = /^\d{3}_[a-z0-9_]+\.sql$/;

export async function listMigrationFiles() {
  const files = await readdir(migrationsDir);
  return files.filter((file) => MIGRATION_FILE.test(file)).sort();
}

export function checksum(sql) {
  // Normalise line endings so Windows and Unix checkouts produce the same checksum.
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

async function openServerConnection() {
  return mysql.createConnection({ ...connectionOptions, multipleStatements: true });
}

export async function createDatabaseIfMissing() {
  const conn = await openServerConnection();
  try {
    await conn.query(
      'CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci',
      [env.db.name],
    );
  } finally {
    await conn.end();
  }
}

export async function dropDatabase() {
  const conn = await openServerConnection();
  try {
    await conn.query('DROP DATABASE IF EXISTS ??', [env.db.name]);
  } finally {
    await conn.end();
  }
}

async function openDatabaseConnection() {
  const conn = await mysql.createConnection({
    ...connectionOptions,
    database: env.db.name,
    multipleStatements: true,
  });
  await conn.query("SET time_zone = '+00:00'");
  await conn.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(255) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);
  return conn;
}

async function readApplied(conn) {
  const [rows] = await conn.query('SELECT version, checksum FROM schema_migrations');
  return new Map(rows.map((row) => [row.version, row.checksum]));
}

export async function getMigrationStatus() {
  await createDatabaseIfMissing();
  const conn = await openDatabaseConnection();
  try {
    const applied = await readApplied(conn);
    const files = await listMigrationFiles();
    return files.map((file) => ({ version: file, applied: applied.has(file) }));
  } finally {
    await conn.end();
  }
}

export async function runMigrations({ log = console.log } = {}) {
  await createDatabaseIfMissing();
  const conn = await openDatabaseConnection();
  try {
    const applied = await readApplied(conn);
    const files = await listMigrationFiles();
    let count = 0;

    for (const file of files) {
      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      const sum = checksum(sql);

      if (applied.has(file)) {
        if (applied.get(file) !== sum) {
          throw new Error(
            `Migration ${file} was changed after it was applied. ` +
            'Create a new migration instead (or reset your development database).',
          );
        }
        continue;
      }

      log(`Applying ${file} ...`);
      await conn.query(sql);
      await conn.query('INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)', [file, sum]);
      count += 1;
    }

    log(count === 0 ? 'Database is up to date.' : `Applied ${count} migration(s).`);
    return count;
  } finally {
    await conn.end();
  }
}
