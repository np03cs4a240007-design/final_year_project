// Place search for choosing a location on the map (public, rate limited).
import { Router } from 'express';
import { z } from 'zod';
import { validateQuery } from '../middleware/validate.js';
import { searchPlaces } from '../services/geocode.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const placeSearchSchema = z
  .object({
    q: z.string({ required_error: 'Type a place to search for.', invalid_type_error: 'Type a place to search for.' })
      .trim()
      .min(3, 'Type at least 3 characters.')
      .max(120, 'Use at most 120 characters.')
      .transform((value) => value.replace(/\s+/g, ' ')),
  })
  .strict();

export function createPlacesRouter(limits) {
  const router = Router();

  // GET /api/places/search?q=
  router.get('/search', limits.placeSearch, validateQuery(placeSearchSchema), asyncHandler(async (req, res) => {
    res.json(await searchPlaces(req.validatedQuery.q));
  }));

  return router;
}
