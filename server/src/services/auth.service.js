// Account creation, login and password changes.
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';
import { createSession, deleteExpiredSessions, deleteOtherSessions } from './session.service.js';

// Compared against when the email is unknown, so a login for a non-existent account
// takes as long as one with a wrong password (no timing-based account discovery).
const DUMMY_HASH = bcrypt.hashSync('equipshare-timing-placeholder', env.bcryptRounds);

const INVALID_CREDENTIALS = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'The email address or password is incorrect.');

// Creates users + user_profiles rows in one transaction. `role` must already be
// validated by the caller: self-registration only allows renter/owner, while the
// trusted admin CLI may pass 'admin'.
export async function createAccount({ fullName, email, password, role }) {
  const passwordHash = await bcrypt.hash(password, env.bcryptRounds);
  try {
    return await withTransaction(async (conn) => {
      const [result] = await conn.query(
        'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)',
        [email, passwordHash, role],
      );
      await conn.query('INSERT INTO user_profiles (user_id, full_name) VALUES (?, ?)', [result.insertId, fullName]);
      return result.insertId;
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email address already exists.', [
        { field: 'email', message: 'An account with this email address already exists. Try logging in instead.' },
      ]);
    }
    throw error;
  }
}

export async function registerUser(details) {
  const userId = await createAccount(details);
  const token = await createSession(userId);
  return { userId, token };
}

export async function loginUser({ email, password }) {
  const [rows] = await pool.query('SELECT id, password_hash, account_status FROM users WHERE email = ?', [email]);
  const user = rows[0];
  const passwordMatches = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);

  if (!user || !passwordMatches) throw INVALID_CREDENTIALS();
  if (user.account_status === 'suspended') {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. Contact an EquipShare administrator.');
  }

  await deleteExpiredSessions(user.id);
  const token = await createSession(user.id);
  await pool.query('UPDATE users SET last_login_at = UTC_TIMESTAMP(3) WHERE id = ?', [user.id]);
  return { userId: user.id, token };
}

// Verifies the current password, stores the new hash, and signs out every other
// session of this user. The session making the request stays signed in.
export async function changePassword(userId, currentSessionToken, { currentPassword, newPassword }) {
  const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [userId]);
  if (rows.length === 0) throw new AppError(404, 'USER_NOT_FOUND', 'Account not found.');

  const matches = await bcrypt.compare(currentPassword, rows[0].password_hash);
  if (!matches) {
    throw new AppError(400, 'WRONG_PASSWORD', 'Your current password is incorrect.', [
      { field: 'currentPassword', message: 'This does not match your current password.' },
    ]);
  }

  const newHash = await bcrypt.hash(newPassword, env.bcryptRounds);
  await withTransaction(async (conn) => {
    await conn.query('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, userId]);
    await deleteOtherSessions(userId, currentSessionToken, conn);
  });
}
