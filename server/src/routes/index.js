// Mounts every feature router under /api. Add new modules here.
import { Router } from 'express';
import { loadSession } from '../middleware/authenticate.js';
import { checkOrigin, requireCsrf } from '../middleware/csrf.js';
import { createAuthRateLimits } from '../middleware/rateLimits.js';
import adminRoutes from './admin.routes.js';
import { createAuthRouter } from './auth.routes.js';
import { createBookingsRouter } from './bookings.routes.js';
import categoryRoutes from './categories.routes.js';
import equipmentRoutes from './equipment.routes.js';
import { createHandoversRouter } from './handovers.routes.js';
import healthRoutes from './health.routes.js';
import ownerRoutes from './owner.routes.js';
import paymentRoutes from './payments.routes.js';
import { createPlacesRouter } from './places.routes.js';
import { createReportsRouter } from './reports.routes.js';
import { createUsersRouter } from './users.routes.js';

// options.rateLimits lets tests override the limits (see middleware/rateLimits.js).
export function createApiRouter(options = {}) {
  const router = Router();
  const limits = createAuthRateLimits(options.rateLimits);

  // Health is mounted before session handling so it never needs the sessions table.
  router.use('/health', healthRoutes);

  router.use(checkOrigin);
  router.use(loadSession);
  router.use(requireCsrf);

  router.use('/auth', createAuthRouter(limits));
  router.use('/users', createUsersRouter(limits));
  router.use('/categories', categoryRoutes);
  router.use('/equipment', equipmentRoutes);
  router.use('/places', createPlacesRouter(limits));
  router.use('/owner', ownerRoutes);
  router.use('/bookings', createBookingsRouter(limits));
  router.use('/payments', paymentRoutes);
  router.use('/handovers', createHandoversRouter(limits));
  router.use('/reports', createReportsRouter(limits));
  router.use('/admin', adminRoutes);

  return router;
}
