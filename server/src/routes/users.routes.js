import { Router } from 'express';
import { changeMyPassword, getUserProfile, updateMyPreferences, updateMyProfile } from '../controllers/users.controller.js';
import { requireAuth } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { changePasswordSchema, updatePreferencesSchema, updateProfileSchema } from '../validation/user.schemas.js';

export function createUsersRouter(limits) {
  const router = Router();

  router.use(requireAuth);
  router.patch('/me/profile', validateBody(updateProfileSchema), asyncHandler(updateMyProfile));
  router.patch('/me/preferences', validateBody(updatePreferencesSchema), asyncHandler(updateMyPreferences));
  router.put('/me/password', limits.password, validateBody(changePasswordSchema), asyncHandler(changeMyPassword));
  router.get('/:id', asyncHandler(getUserProfile));

  return router;
}
