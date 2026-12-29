// API foundation tests. Run with `npm test` (uses Node's built-in test runner).
// The health test needs MySQL running with migrations applied (`npm run db:migrate`).
import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';

const app = createApp();

after(async () => {
  await pool.end();
});

describe('error handling', () => {
  test('unknown API routes return a JSON 404', async () => {
    const res = await request(app).get('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('malformed JSON bodies return a 400 with a clear code', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_JSON');
  });
});

describe('GET /api/health', () => {
  test('reports a connected, fully migrated database', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(
      res.status,
      200,
      `Expected 200, got ${res.status}: ${JSON.stringify(res.body.database)}`,
    );
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.database.status, 'ok');
    assert.equal(res.body.database.migrations.pending, 0);
    assert.ok(!Number.isNaN(Date.parse(res.body.serverTime)));
  });
});
