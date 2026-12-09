import { changePassword } from '../services/auth.service.js';
import { getPublicProfile, updatePreferences, updateProfile } from '../services/user.service.js';
import { userIdParamSchema } from '../validation/user.schemas.js';
import { AppError } from '../utils/AppError.js';

// PATCH /api/users/me/profile. Always updates the signed-in user; the target is never read from the request.
export async function updateMyProfile(req, res) {
  const user = await updateProfile(req.user.id, req.body);
  res.json({ user });
}

// PATCH /api/users/me/preferences (interface theme, saved for every device)
export async function updateMyPreferences(req, res) {
  res.json({ user: await updatePreferences(req.user.id, req.body) });
}

// PUT /api/users/me/password
export async function changeMyPassword(req, res) {
  await changePassword(req.user.id, req.sessionToken, req.body);
  res.json({ message: 'Your password has been changed. Any other devices have been signed out.' });
}

// GET /api/users/:id. Public profile fields only.
export async function getUserProfile(req, res) {
  const parsed = userIdParamSchema.safeParse(req.params);
  if (!parsed.success) throw new AppError(404, 'USER_NOT_FOUND', 'This user does not exist.');
  res.json({ user: await getPublicProfile(parsed.data.id) });
}
