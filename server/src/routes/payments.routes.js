// Any signed-in user reaches the service, which decides from the database whether this
// user is the booking's renter, the listing owner or an administrator, and what they may do.
import { Router } from 'express';
import { act } from '../controllers/payments.controller.js';
import { requireAuth } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { paymentActionSchema } from '../validation/payment.schemas.js';

const router = Router();

router.post('/:id/actions', requireAuth, validateBody(paymentActionSchema), asyncHandler(act));

export default router;
