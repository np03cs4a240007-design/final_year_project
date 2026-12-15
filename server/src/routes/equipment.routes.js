import { Router } from 'express';
import {
  addImages,
  availability,
  changeStatus,
  create,
  getDetails,
  map,
  removeImage,
  search,
  update,
} from '../controllers/equipment.controller.js';
import { listForListing } from '../controllers/reviews.controller.js';
import { requireRole } from '../middleware/authenticate.js';
import { uploadListingPhotos } from '../middleware/upload.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { periodQuerySchema } from '../validation/booking.schemas.js';
import { listingReviewsQuerySchema } from '../validation/review.schemas.js';
import {
  createListingSchema,
  listingStatusSchema,
  searchQuerySchema,
  updateListingSchema,
} from '../validation/equipment.schemas.js';

const router = Router();

// Public
router.get('/', validateQuery(searchQuerySchema), asyncHandler(search));
router.get('/map', validateQuery(searchQuerySchema), asyncHandler(map));
router.get('/:id', asyncHandler(getDetails));
router.get('/:id/availability', validateQuery(periodQuerySchema), asyncHandler(availability));
router.get('/:id/reviews', validateQuery(listingReviewsQuerySchema), asyncHandler(listForListing));

// Owners create; owners (own listings only) and administrators change.
// Ownership is checked in the service against the database, not the request.
router.post('/', requireRole('owner'), validateBody(createListingSchema), asyncHandler(create));
router.patch('/:id', requireRole('owner', 'admin'), validateBody(updateListingSchema), asyncHandler(update));
router.patch('/:id/status', requireRole('owner', 'admin'), validateBody(listingStatusSchema), asyncHandler(changeStatus));
router.post('/:id/images', requireRole('owner', 'admin'), uploadListingPhotos, asyncHandler(addImages));
router.delete('/:id/images/:imageId', requireRole('owner', 'admin'), asyncHandler(removeImage));

export default router;
