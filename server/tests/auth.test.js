// Module 1 tests: registration, login, logout, sessions, profile and password changes.
// Needs MySQL with migrations applied. Every account created here uses the reserved
// @auth-test.invalid domain and is deleted when the tests finish.
import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';

const TEST_DOMAIN = 'auth-test.invalid';
const PASSWORD = 'Correct-horse-42';

// Generous limits so normal tests never hit them; the rate-limit test builds its own app.
const app = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 100, registerLimit: 100, passwordLimit: 100 } });

let counter = 0;
function testEmail(label = 'user') {
  counter += 1;
  return `${label}.${Date.now().toString(36)}${counter}@${TEST_DOMAIN}`;
}

async function signUp(overrides = {}) {
  const agent = request.agent(app);
  const body = { fullName: 'Test User', email: testEmail(), password: PASSWORD, role: 'renter', ...overrides };
  const res = await agent.post('/api/auth/register').send(body);
  assert.equal(res.status, 201, `register failed: ${JSON.stringify(res.body)}`);
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  return { agent, body, user: res.body.user, csrf: res.body.csrfToken, cookie };
}

after(async () => {
  await pool.query('DELETE FROM users WHERE email LIKE ?', [`%@${TEST_DOMAIN}`]);
  await pool.end();
});

describe('registration', () => {
  test('creates an account, signs the user in and never returns secrets', async () => {
    const agent = request.agent(app);
    const email = testEmail('new');
    const res = await agent
      .post('/api/auth/register')
      .send({ fullName: '  Sita Sharma ', email: `  ${email.toUpperCase()} `, password: PASSWORD, role: 'owner' });

    assert.equal(res.status, 201);
    assert.equal(res.body.user.email, email, 'email is trimmed and lower-cased');
    assert.equal(res.body.user.role, 'owner');
    assert.equal(res.body.user.profile.fullName, 'Sita Sharma');
    assert.ok(res.body.csrfToken);

    const serialized = JSON.stringify(res.body);
    assert.ok(!/password/i.test(serialized), 'no password or hash in the response');
    assert.ok(!serialized.includes(res.headers['set-cookie'][0].split(';')[0].split('=')[1]), 'session token is not in the body');

    const cookie = res.headers['set-cookie'][0];
    assert.match(cookie, /^es_session=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);

    const me = await agent.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, email);
  });

  test('stores a bcrypt hash, not the plain password', async () => {
    const { user } = await signUp();
    const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [user.id]);
    assert.notEqual(rows[0].password_hash, PASSWORD);
    assert.match(rows[0].password_hash, /^\$2[aby]\$\d{2}\$/);
  });

  test('rejects a duplicate email, regardless of letter case', async () => {
    const { body } = await signUp();
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...body, email: body.email.toUpperCase() });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'EMAIL_TAKEN');
    assert.equal(res.body.error.details[0].field, 'email');
  });

  test('returns field-level errors for invalid input', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ fullName: 'A', email: 'not-an-email', password: 'short', role: 'renter' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    // A field may report more than one problem (e.g. too short AND no number).
    const fields = [...new Set(res.body.error.details.map((d) => d.field))].sort();
    assert.deepEqual(fields, ['email', 'fullName', 'password']);
  });
});

describe('login', () => {
  test('succeeds with the correct password, using any email letter case', async () => {
    const { body } = await signUp();
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').send({ email: body.email.toUpperCase(), password: PASSWORD });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.email, body.email);
    assert.equal((await agent.get('/api/auth/me')).status, 200);
  });

  test('rejects a wrong password and an unknown email with the same response', async () => {
    const { body } = await signUp();
    const wrongPassword = await request(app).post('/api/auth/login').send({ email: body.email, password: 'Wrong-pass-99' });
    const unknownEmail = await request(app).post('/api/auth/login').send({ email: testEmail('nobody'), password: PASSWORD });

    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.equal(wrongPassword.body.error.code, 'INVALID_CREDENTIALS');
    assert.deepEqual(wrongPassword.body, unknownEmail.body, 'responses must not reveal whether the email exists');
    assert.equal(wrongPassword.headers['set-cookie'], undefined);
  });

  test('rate-limits repeated failed attempts', async () => {
    const limitedApp = createApp({ rateLimits: { bookingRequestLimit: 10000, reportLimit: 10000, loginLimit: 3 } });
    const attempt = () => request(limitedApp).post('/api/auth/login').send({ email: testEmail('limit'), password: 'Wrong-pass-99' });
    for (let i = 0; i < 3; i += 1) assert.equal((await attempt()).status, 401);
    const blocked = await attempt();
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error.code, 'TOO_MANY_ATTEMPTS');
  });

  test('refuses suspended accounts, including their existing sessions', async () => {
    const { agent, body, user } = await signUp();
    await pool.query("UPDATE users SET account_status = 'suspended' WHERE id = ?", [user.id]);

    const login = await request(app).post('/api/auth/login').send({ email: body.email, password: PASSWORD });
    assert.equal(login.status, 403);
    assert.equal(login.body.error.code, 'ACCOUNT_SUSPENDED');

    const me = await agent.get('/api/auth/me');
    assert.equal(me.status, 403);
  });
});

describe('unauthenticated requests', () => {
  for (const [method, path] of [
    ['get', '/api/auth/me'],
    ['patch', '/api/users/me/profile'],
    ['put', '/api/users/me/password'],
    ['get', '/api/users/1'],
  ]) {
    test(`${method.toUpperCase()} ${path} returns 401`, async () => {
      const res = await request(app)[method](path).send({});
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'AUTH_REQUIRED');
    });
  }

  test('a forged or random session cookie is rejected', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', 'es_session=not-a-real-session');
    assert.equal(res.status, 401);
  });
});

describe('role escalation and mass assignment', () => {
  test('nobody can register as an administrator', async () => {
    const email = testEmail('wannabe');
    const res = await request(app)
      .post('/api/auth/register')
      .send({ fullName: 'Wannabe Admin', email, password: PASSWORD, role: 'admin' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.details[0].field, 'role');

    const [rows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    assert.equal(rows.length, 0, 'no account was created');
  });

  test('registration rejects extra fields such as accountStatus', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ fullName: 'Sneaky', email: testEmail(), password: PASSWORD, role: 'renter', accountStatus: 'active', isDemoData: true });
    assert.equal(res.status, 400);
    const fields = res.body.error.details.map((d) => d.field).sort();
    assert.deepEqual(fields, ['accountStatus', 'isDemoData']);
  });

  test('profile updates cannot change role, email or another user id', async () => {
    const { agent, csrf, user } = await signUp();
    for (const extra of [{ role: 'admin' }, { email: testEmail() }, { userId: 1 }, { accountStatus: 'active' }]) {
      const res = await agent.patch('/api/users/me/profile').set('X-CSRF-Token', csrf).send({ fullName: 'New Name', ...extra });
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(extra)}`);
    }
    const me = await agent.get('/api/auth/me');
    assert.equal(me.body.user.role, 'renter');
    assert.equal(me.body.user.email, user.email);
    assert.equal(me.body.user.profile.fullName, 'Test User');
  });
});

describe('profile ownership and privacy', () => {
  test('a user updates only their own profile', async () => {
    const alice = await signUp({ fullName: 'Alice Owner', role: 'owner' });
    const bob = await signUp({ fullName: 'Bob Renter' });

    const res = await alice.agent
      .patch('/api/users/me/profile')
      .set('X-CSRF-Token', alice.csrf)
      .send({ phone: '9841234567', city: 'Lalitpur', bio: 'Tools for weekend projects.' });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.profile.city, 'Lalitpur');
    assert.equal(res.body.user.profile.fullName, 'Alice Owner', 'unchanged fields are kept');

    const bobMe = await bob.agent.get('/api/auth/me');
    assert.equal(bobMe.body.user.profile.city, null);
    assert.equal(bobMe.body.user.profile.fullName, 'Bob Renter');
  });

  test('empty strings clear optional fields', async () => {
    const { agent, csrf } = await signUp();
    await agent.patch('/api/users/me/profile').set('X-CSRF-Token', csrf).send({ city: 'Pokhara' });
    const res = await agent.patch('/api/users/me/profile').set('X-CSRF-Token', csrf).send({ city: '' });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.profile.city, null);
  });

  test("another user's public profile hides private details", async () => {
    const alice = await signUp({ fullName: 'Alice Owner', role: 'owner' });
    await alice.agent.patch('/api/users/me/profile').set('X-CSRF-Token', alice.csrf)
      .send({ phone: '9841234567', city: 'Lalitpur', addressLine: 'Jawalakhel 5' });
    const bob = await signUp();

    const res = await bob.agent.get(`/api/users/${alice.user.id}`);
    assert.equal(res.status, 200);
    // Owners also show their reputation (no reviews yet: no average, never a placeholder score).
    assert.deepEqual(Object.keys(res.body.user).sort(), ['city', 'fullName', 'id', 'memberSince', 'ownerRating', 'role']);
    assert.deepEqual(res.body.user.ownerRating, { average: null, count: 0 });
    assert.equal(res.body.user.city, 'Lalitpur');
  });

  test('unknown or malformed user ids return 404', async () => {
    const { agent } = await signUp();
    assert.equal((await agent.get('/api/users/999999999')).status, 404);
    assert.equal((await agent.get('/api/users/abc')).status, 404);
  });
});

describe('CSRF and origin protection', () => {
  test('a signed-in change request without the CSRF header is rejected', async () => {
    const { agent } = await signUp();
    const res = await agent.patch('/api/users/me/profile').send({ city: 'Bhaktapur' });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'CSRF_INVALID');
  });

  test('requests from a foreign browser origin are rejected', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: testEmail(), password: PASSWORD });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'ORIGIN_NOT_ALLOWED');
  });
});

describe('logout and session invalidation', () => {
  test('logout invalidates the session on the server, not just in the browser', async () => {
    const { agent, csrf, cookie } = await signUp();
    const res = await agent.post('/api/auth/logout').set('X-CSRF-Token', csrf);
    assert.equal(res.status, 204);
    assert.match(res.headers['set-cookie'][0], /es_session=;/);

    // Replaying the old cookie value must not work.
    const replay = await request(app).get('/api/auth/me').set('Cookie', cookie);
    assert.equal(replay.status, 401);
  });

  test('changing the password signs out other sessions but keeps the current one', async () => {
    const first = await signUp();
    const second = request.agent(app);
    await second.post('/api/auth/login').send({ email: first.body.email, password: PASSWORD }).expect(200);

    const wrong = await first.agent.put('/api/users/me/password').set('X-CSRF-Token', first.csrf)
      .send({ currentPassword: 'Not-my-pass-1', newPassword: 'Brand-new-pass-7' });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error.code, 'WRONG_PASSWORD');

    const changed = await first.agent.put('/api/users/me/password').set('X-CSRF-Token', first.csrf)
      .send({ currentPassword: PASSWORD, newPassword: 'Brand-new-pass-7' });
    assert.equal(changed.status, 200);

    assert.equal((await first.agent.get('/api/auth/me')).status, 200, 'current session stays signed in');
    assert.equal((await second.get('/api/auth/me')).status, 401, 'other session is signed out');

    const oldLogin = await request(app).post('/api/auth/login').send({ email: first.body.email, password: PASSWORD });
    assert.equal(oldLogin.status, 401);
    const newLogin = await request(app).post('/api/auth/login').send({ email: first.body.email, password: 'Brand-new-pass-7' });
    assert.equal(newLogin.status, 200);
  });
});
