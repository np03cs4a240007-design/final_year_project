// Multipart upload handling. Files are kept in memory only until their bytes are validated
// and written to disk (services/equipmentImage.service.js, services/condition.service.js).
import multer from 'multer';
import { MAX_PHOTOS_PER_SUBMISSION } from '../services/condition.service.js';
import { MAX_IMAGES_PER_LISTING } from '../services/equipmentImage.service.js';
import { MAX_IMAGE_BYTES } from '../utils/imageFiles.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: MAX_IMAGES_PER_LISTING,
    fields: 0,
  },
});

// Expects the form field name "photos" (one or more files).
export const uploadListingPhotos = upload.array('photos', MAX_IMAGES_PER_LISTING);

// Condition reports: up to 8 photos plus a few short text fields (stage, grade, notes).
const conditionUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: MAX_PHOTOS_PER_SUBMISSION,
    fields: 4,
    fieldSize: 16 * 1024,
  },
});

export const uploadConditionPhotos = conditionUpload.array('photos', MAX_PHOTOS_PER_SUBMISSION);
