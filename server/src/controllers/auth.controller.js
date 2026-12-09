import { loginUser, registerUser } from '../services/auth.service.js';
import {
  SESSION_COOKIE,
  clearSessionCookieOptions,
  csrfTokenFor,
  deleteSession,
  sessionCookieOptions,
} from '../services/session.service.js';
import { getAccount } from '../services/user.service.js';

async function startSession(req, res, { userId, token }, status) {
  // Signing in from a browser that already had a session replaces it.
  if (req.sessionToken) await deleteSession(req.sessionToken);
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions);
  res.status(status).json({ user: await getAccount(userId), csrfToken: csrfTokenFor(token) });
}

// POST /api/auth/register
export async function register(req, res) {
  const result = await registerUser(req.body);
  await startSession(req, res, result, 201);
}

// POST /api/auth/login
export async function login(req, res) {
  const result = await loginUser(req.body);
  await startSession(req, res, result, 200);
}

// POST /api/auth/logout. Always succeeds; deleting the session row invalidates the cookie.
export async function logout(req, res) {
  if (req.sessionToken) await deleteSession(req.sessionToken);
  res.clearCookie(SESSION_COOKIE, clearSessionCookieOptions);
  res.status(204).end();
}

// GET /api/auth/me
export async function me(req, res) {
  res.json({ user: await getAccount(req.user.id), csrfToken: csrfTokenFor(req.sessionToken) });
}
