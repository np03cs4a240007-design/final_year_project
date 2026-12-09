import { Router } from 'express';
import { login, logout, me, register } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { loginSchema, registerSchema } from '../validation/auth.schemas.js';

export function createAuthRouter(limits) {
  const router = Router();

  router.post('/register', limits.register, validateBody(registerSchema), asyncHandler(register));
  router.post('/login', limits.login, validateBody(loginSchema), asyncHandler(login));
  router.post('/logout', asyncHandler(logout));
  router.get('/me', requireAuth, asyncHandler(me));

  return router;
}
