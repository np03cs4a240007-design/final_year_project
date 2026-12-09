import {
  changeListingStatus,
  createListing,
  getListingDetails,
  listOwnerListings,
  updateListing,
} from '../services/equipment.service.js';
import { addListingImages, removeListingImage } from '../services/equipmentImage.service.js';
import { checkListingAvailability, mapListings, searchListings } from '../services/marketplace.service.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/params.js';

const listingId = (req) => parseId(req.params.id, 'This listing does not exist.');

// GET /api/equipment (public search)
export async function search(req, res) {
  res.json(await searchListings(req.validatedQuery));
}

// GET /api/equipment/map (public: the same filters as search, as map markers)
export async function map(req, res) {
  res.json(await mapListings(req.validatedQuery));
}

// GET /api/equipment/:id (public details; owners and admins also see non-public listings)
export async function getDetails(req, res) {
  res.json({ listing: await getListingDetails(listingId(req), req.user) });
}

// GET /api/equipment/:id/availability?startAt=&endAt=  (ISO 8601 instants with offset)
export async function availability(req, res) {
  res.json({ availability: await checkListingAvailability(listingId(req), req.validatedQuery, req.user) });
}

// POST /api/equipment. The owner is always the signed-in user, never a request field.
export async function create(req, res) {
  res.status(201).json({ listing: await createListing(req.user, req.body) });
}

// PATCH /api/equipment/:id
export async function update(req, res) {
  res.json({ listing: await updateListing(req.user, listingId(req), req.body) });
}

// PATCH /api/equipment/:id/status
export async function changeStatus(req, res) {
  res.json(await changeListingStatus(req.user, listingId(req), req.body));
}

// POST /api/equipment/:id/images (multipart, field "photos")
export async function addImages(req, res) {
  res.status(201).json({ images: await addListingImages(req.user, listingId(req), req.files) });
}

// DELETE /api/equipment/:id/images/:imageId
export async function removeImage(req, res) {
  const imageId = parseId(req.params.imageId, 'This photo does not exist.');
  res.json({ images: await removeListingImage(req.user, listingId(req), imageId) });
}

const OWNER_STATUS_FILTERS = ['draft', 'active', 'inactive', 'suspended'];

// GET /api/owner/equipment?status=
export async function listMine(req, res) {
  const { status } = req.query;
  if (status !== undefined && status !== '' && !OWNER_STATUS_FILTERS.includes(status)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some filters need attention.', [
      { field: 'status', message: 'Choose draft, active, inactive or suspended.' },
    ]);
  }
  res.json(await listOwnerListings(req.user.id, status || undefined));
}
