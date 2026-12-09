// Server-side sessions stored in user_sessions.
// - The session token is 32 random bytes, sent only in an HttpOnly cookie.
// - The database stores SHA-256(token), never the token itself.
// - The CSRF token is HMAC(SESSION_SECRET, session token): the server can recompute it
//   for every request, so it needs no storage, and another site cannot guess it.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';

export const SESSION_COOKIE = 'es_session';

const baseCookieOptions = {
  httpOnly: true,
  secure: env.isProduction,
  sameSite: 'lax',
  path: '/',
};

export const sessionCookieOptions = { ...baseCookieOptions, maxAge: env.sessionTtlDays * 24 * 60 * 60 * 1000 };
// clearCookie must receive the same attributes (minus maxAge) to remove the cookie.
export const clearSessionCookieOptions = baseCookieOptions;

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function csrfTokenFor(sessionToken) {
  return createHmac('sha256', env.sessionSecret).update(sessionToken).digest('base64url');
}

export function isValidCsrfToken(sessionToken, provided) {
  if (typeof provided !== 'string' || provided.length === 0) return false;
  const expected = Buffer.from(csrfTokenFor(sessionToken));
  const actual = Buffer.from(provided);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// `db` may be a pooled connection inside a transaction, or the pool itself.
export async function createSession(userId, db = pool) {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    'INSERT INTO user_sessions (user_id, token_hash, expires_at) VALUES (?, ?, UTC_TIMESTAMP(3) + INTERVAL ? DAY)',
    [userId, hashToken(token), env.sessionTtlDays],
  );
  return token;
}

// Returns the session's user, or null when the token is unknown or expired.
export async function findSessionUser(token) {
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.role, u.account_status
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP(3)`,
    [hashToken(token)],
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  return { id: row.id, email: row.email, role: row.role, accountStatus: row.account_status };
}

export async function deleteSession(token) {
  await pool.query('DELETE FROM user_sessions WHERE token_hash = ?', [hashToken(token)]);
}

export async function deleteOtherSessions(userId, keepToken, db = pool) {
  await db.query('DELETE FROM user_sessions WHERE user_id = ? AND token_hash <> ?', [userId, hashToken(keepToken)]);
}

export async function deleteExpiredSessions(userId) {
  await pool.query('DELETE FROM user_sessions WHERE user_id = ? AND expires_at <= UTC_TIMESTAMP(3)', [userId]);
}
