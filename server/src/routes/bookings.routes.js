// Role checks here are the first gate; the service then checks the user's relationship to
// the specific booking (renter, listing owner or administrator) against the database.
import { Router } from 'express';
import { approve, cancel, create, getOne, listMine, reject } from '../controllers/bookings.controller.js';
import {
  amend as amendConditionReport, list as listConditionReports, photo as conditionPhoto, submit as submitConditionReport,
} from '../controllers/condition.controller.js';
import { issueCode } from '../controllers/handovers.controller.js';
import { getLedger } from '../controllers/payments.controller.js';
import { create as createBookingReview, listForBooking as listBookingReviews } from '../controllers/reviews.controller.js';
import { requireAuth, requireRole } from '../middleware/authenticate.js';
import { uploadConditionPhotos } from '../middleware/upload.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { approveSchema, cancelSchema, createBookingSchema, rejectSchema } from '../validation/booking.schemas.js';
import { conditionAmendmentSchema, conditionReportSchema } from '../validation/condition.schemas.js';
import { createReviewSchema } from '../validation/review.schemas.js';
import { issueCodeSchema } from '../validation/handover.schemas.js';

export function createBookingsRouter(limits) {
  const router = Router();

  router.post('/', requireRole('renter'), limits.bookingRequest, validateBody(createBookingSchema), asyncHandler(create));
  router.get('/mine', requireRole('renter'), asyncHandler(listMine));
  router.get('/:id', requireAuth, asyncHandler(getOne));
  router.get('/:id/payments', requireAuth, asyncHandler(getLedger));
  router.post('/:id/approve', requireRole('owner'), validateBody(approveSchema), asyncHandler(approve));
  router.post('/:id/reject', requireRole('owner'), validateBody(rejectSchema), asyncHandler(reject));
  router.post('/:id/cancel', requireAuth, validateBody(cancelSchema), asyncHandler(cancel));
  // Only this booking's renter gets a code; the service explains the refusal to anyone else.
  router.post('/:id/handover/code', requireAuth, limits.handoverCode, validateBody(issueCodeSchema), asyncHandler(issueCode));

  // Condition reports: no update or delete routes exist; corrections are appended.
  router.get('/:id/condition-reports', requireAuth, asyncHandler(listConditionReports));
  router.post('/:id/condition-reports', requireAuth, uploadConditionPhotos, validateBody(conditionReportSchema), asyncHandler(submitConditionReport));
  router.post('/:id/condition-reports/:reportId/amendments', requireAuth, uploadConditionPhotos,
    validateBody(conditionAmendmentSchema), asyncHandler(amendConditionReport));
  router.get('/:id/condition-photos/:photoId', requireAuth, asyncHandler(conditionPhoto));

  // Reviews: created once per type, never edited or deleted (administrators only moderate).
  router.get('/:id/reviews', requireAuth, asyncHandler(listBookingReviews));
  router.post('/:id/reviews', requireAuth, validateBody(createReviewSchema), asyncHandler(createBookingReview));

  return router;
}
