// Any signed-in user reaches the service, which decides from the database whether this user
// is the listing owner of the code's booking. Only failed attempts count towards the limit.
import { Router } from 'express';
import { confirm, preview } from '../controllers/handovers.controller.js';
import { requireAuth } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { handoverVerifySchema } from '../validation/handover.schemas.js';

export function createHandoversRouter(limits) {
  const router = Router();
  router.post('/preview', requireAuth, limits.handover, validateBody(handoverVerifySchema), asyncHandler(preview));
  router.post('/confirm', requireAuth, limits.handover, validateBody(handoverVerifySchema), asyncHandler(confirm));
  return router;
}
