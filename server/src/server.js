// Entry point: starts the HTTP server and reports database connectivity on startup.
import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { checkDatabase } from './services/health.service.js';

const app = createApp();

const server = app.listen(env.port, async () => {
  console.log(`EquipShare API listening on http://localhost:${env.port} (${env.nodeEnv})`);

  const database = await checkDatabase();
  if (database.status === 'ok') {
    console.log(`Database "${env.db.name}" connected (${database.latencyMs} ms).`);
    if (database.migrations.pending > 0) console.warn(`[db] ${database.hint}`);
  } else {
    // The API keeps running so /api/health can explain the problem.
    console.warn(`[db] Database unavailable (${database.code}). ${database.hint}`);
  }
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down.`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
