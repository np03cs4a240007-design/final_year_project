// Administrator-only endpoints. The admin role is checked here, on the server, for every
// route (the frontend's hidden pages are a convenience, not the protection). Each change is
// written to admin_audit_logs by its service.
import { Router } from 'express';
import {
  auditLogs, bookings, dashboard, listing, listings, moderate as moderateListing, payments, reactivate, report, reports, suspend,
  updateReportStatus, user, users,
} from '../controllers/admin.controller.js';
import { listForModeration, moderate } from '../controllers/reviews.controller.js';
import { requireRole } from '../middleware/authenticate.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  auditQuerySchema, bookingsQuerySchema, listingModerationSchema, listingsQuerySchema, paymentsQuerySchema, reasonSchema, reportUpdateSchema, reportsQuerySchema,
  usersQuerySchema,
} from '../validation/admin.schemas.js';
import { moderateReviewSchema, moderationQuerySchema } from '../validation/review.schemas.js';

const router = Router();

router.use(requireRole('admin'));

router.get('/dashboard', asyncHandler(dashboard));

router.get('/users', validateQuery(usersQuerySchema), asyncHandler(users));
router.get('/users/:id', asyncHandler(user));
router.post('/users/:id/suspend', validateBody(reasonSchema), asyncHandler(suspend));
router.post('/users/:id/reactivate', validateBody(reasonSchema), asyncHandler(reactivate));

router.get('/listings', validateQuery(listingsQuerySchema), asyncHandler(listings));
router.get('/listings/:id', asyncHandler(listing));
// approve | reject (remove from the marketplace) | restore, with a reason; audited.
router.post('/listings/:id/moderation', validateBody(listingModerationSchema), asyncHandler(moderateListing));
router.get('/bookings', validateQuery(bookingsQuerySchema), asyncHandler(bookings));
router.get('/payments', validateQuery(paymentsQuerySchema), asyncHandler(payments));

router.get('/reports', validateQuery(reportsQuerySchema), asyncHandler(reports));
router.get('/reports/:id', asyncHandler(report));
router.post('/reports/:id/status', validateBody(reportUpdateSchema), asyncHandler(updateReportStatus));

router.get('/reviews', validateQuery(moderationQuerySchema), asyncHandler(listForModeration));
router.post('/reviews/:id/moderation', validateBody(moderateReviewSchema), asyncHandler(moderate));

router.get('/audit-logs', validateQuery(auditQuerySchema), asyncHandler(auditLogs));

export default router;
