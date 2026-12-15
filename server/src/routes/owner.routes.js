// The signed-in owner's workspace.
import { Router } from 'express';
import { listForOwner } from '../controllers/bookings.controller.js';
import { listMine } from '../controllers/equipment.controller.js';
import { requireRole } from '../middleware/authenticate.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { addBlockedDates, listBlockedDates, listOwnerPaymentRecords, removeBlockedDates } from '../services/ownerWorkspace.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { parseId } from '../utils/params.js';
import { blockedDatesSchema, ownerPaymentsQuerySchema } from '../validation/owner.schemas.js';

const router = Router();
const listingId = (req) => parseId(req.params.id, 'This listing does not exist.');

router.use(requireRole('owner'));

router.get('/equipment', asyncHandler(listMine));
router.get('/bookings', asyncHandler(listForOwner));

// Availability: periods the owner marks a listing unavailable.
router.get('/equipment/:id/blocked-dates', asyncHandler(async (req, res) => {
  res.json(await listBlockedDates(req.user, listingId(req)));
}));
router.post('/equipment/:id/blocked-dates', validateBody(blockedDatesSchema), asyncHandler(async (req, res) => {
  res.status(201).json(await addBlockedDates(req.user, listingId(req), req.body));
}));
router.delete('/equipment/:id/blocked-dates/:blockId', asyncHandler(async (req, res) => {
  res.json(await removeBlockedDates(req.user, listingId(req), parseId(req.params.blockId, 'This blocked period does not exist.')));
}));

// Fee and deposit records of bookings on the owner's listings (read-only list).
router.get('/payments', validateQuery(ownerPaymentsQuerySchema), asyncHandler(async (req, res) => {
  res.json(await listOwnerPaymentRecords(req.user, req.validatedQuery));
}));

export default router;
