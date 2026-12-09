// Reading and updating user accounts and profiles.
// Responses are built field by field from explicit SELECT lists, so password hashes
// and other internal columns can never leak into API output.
import { pool } from '../db/pool.js';
import { AppError } from '../utils/AppError.js';
import { ownerRating } from './equipment.service.js';

// The signed-in user's own view of their account (private details included).
function toAccount(row) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    accountStatus: row.account_status,
    isDemoData: Boolean(row.is_demo_data),
    createdAt: row.created_at,
    profile: {
      fullName: row.full_name,
      phone: row.phone,
      city: row.city,
      addressLine: row.address_line,
      bio: row.bio,
    },
    // Interface settings that follow the user across devices.
    preferences: { theme: row.theme_preference },
  };
}

export async function getAccount(userId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.role, u.account_status, u.is_demo_data, u.created_at,
            p.full_name, p.phone, p.city, p.address_line, p.bio, p.theme_preference
       FROM users u
       JOIN user_profiles p ON p.user_id = u.id
      WHERE u.id = ?`,
    [userId],
  );
  if (rows.length === 0) throw new AppError(404, 'USER_NOT_FOUND', 'Account not found.');
  return toAccount(rows[0]);
}

// Maps API field names to columns. Only these columns can ever be updated here.
const PROFILE_COLUMNS = {
  fullName: 'full_name',
  phone: 'phone',
  city: 'city',
  addressLine: 'address_line',
  bio: 'bio',
};

export async function updateProfile(userId, changes) {
  const entries = Object.entries(changes).filter(([key]) => key in PROFILE_COLUMNS);
  if (entries.length > 0) {
    // Column names come from the fixed map above; values are parameterised.
    const assignments = entries.map(([key]) => `${PROFILE_COLUMNS[key]} = ?`).join(', ');
    await pool.query(`UPDATE user_profiles SET ${assignments} WHERE user_id = ?`, [
      ...entries.map(([, value]) => value),
      userId,
    ]);
  }
  return getAccount(userId);
}

// PATCH /users/me/preferences. input: { theme }.
export async function updatePreferences(userId, { theme }) {
  await pool.query('UPDATE user_profiles SET theme_preference = ? WHERE user_id = ?', [theme, userId]);
  return getAccount(userId);
}

// What any signed-in user may see about another renter or owner: no email, phone or address.
// Administrator accounts are not exposed.
export async function getPublicProfile(userId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.role, u.created_at, p.full_name, p.city
       FROM users u
       JOIN user_profiles p ON p.user_id = u.id
      WHERE u.id = ? AND u.role <> 'admin'`,
    [userId],
  );
  if (rows.length === 0) throw new AppError(404, 'USER_NOT_FOUND', 'This user does not exist.');
  const row = rows[0];
  const profile = { id: row.id, fullName: row.full_name, city: row.city, role: row.role, memberSince: row.created_at };
  // Owners' reputation from renters' published owner reviews (null average when there are none).
  if (row.role === 'owner') profile.ownerRating = await ownerRating(pool, row.id);
  return profile;
}
