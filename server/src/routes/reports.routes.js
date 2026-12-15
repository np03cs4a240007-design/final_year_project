// Problem reports filed by renters and owners. The service checks the reporter's
// relationship to the booking, listing or person from the database.
import { Router } from 'express';
import { createReport, listMyReports } from '../services/report.service.js';
import { requireAuth } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { createReportSchema } from '../validation/admin.schemas.js';

export function createReportsRouter(limits) {
  const router = Router();

  // POST /api/reports
  router.post('/', requireAuth, limits.report, validateBody(createReportSchema), asyncHandler(async (req, res) => {
    res.status(201).json({ report: await createReport(req.user, req.body) });
  }));

  // GET /api/reports/mine
  router.get('/mine', requireAuth, asyncHandler(async (req, res) => {
    res.json(await listMyReports(req.user));
  }));

  return router;
}
