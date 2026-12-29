// Unit tests for requireAuth / requireRole, using a tiny app whose "session" is
// supplied by a test header. No database needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { requireRole } from '../src/middleware/authenticate.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

function appWithUser() {
  const app = express();
  app.use((req, res, next) => {
    const role = req.get('x-test-role');
    if (role) req.user = { id: 1, role, accountStatus: req.get('x-test-status') ?? 'active' };
    next();
  });
  app.get('/admin-only', requireRole('admin'), (req, res) => res.json({ ok: true }));
  app.get('/owners-and-admins', requireRole('owner', 'admin'), (req, res) => res.json({ ok: true }));
  app.use(errorHandler);
  return app;
}

const app = appWithUser();

test('requireRole rejects anonymous requests with 401', async () => {
  const res = await request(app).get('/admin-only');
  assert.equal(res.status, 401);
});

test('requireRole rejects renters and owners from admin routes with 403', async () => {
  for (const role of ['renter', 'owner']) {
    const res = await request(app).get('/admin-only').set('x-test-role', role);
    assert.equal(res.status, 403, role);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  }
});

test('requireRole allows each listed role', async () => {
  assert.equal((await request(app).get('/admin-only').set('x-test-role', 'admin')).status, 200);
  assert.equal((await request(app).get('/owners-and-admins').set('x-test-role', 'owner')).status, 200);
  assert.equal((await request(app).get('/owners-and-admins').set('x-test-role', 'renter')).status, 403);
});

test('suspended users are rejected even with the right role', async () => {
  const res = await request(app).get('/admin-only').set('x-test-role', 'admin').set('x-test-status', 'suspended');
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'ACCOUNT_SUSPENDED');
});
