import {
  addConditionAmendment, conditionPhotoFile, getConditionReports, submitConditionReport,
} from '../services/condition.service.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/params.js';

const bookingId = (req) => parseId(req.params.id, 'This booking does not exist.');

// GET /api/bookings/:id/condition-reports
export async function list(req, res) {
  res.json({ conditionReports: await getConditionReports(req.user, bookingId(req)) });
}

// POST /api/bookings/:id/condition-reports (multipart: stage, conditionGrade, notes, photos[])
export async function submit(req, res) {
  res.status(201).json({ report: await submitConditionReport(req.user, bookingId(req), req.body, req.files) });
}

// POST /api/bookings/:id/condition-reports/:reportId/amendments (multipart: note, photos[])
export async function amend(req, res) {
  const reportId = parseId(req.params.reportId, 'This condition report does not exist for this booking.');
  res.status(201).json({ report: await addConditionAmendment(req.user, bookingId(req), reportId, req.body, req.files) });
}

// GET /api/bookings/:id/condition-photos/:photoId. Streams the private file after the
// service has checked the viewer and that the photo belongs to this booking.
export async function photo(req, res, next) {
  const photoId = parseId(req.params.photoId, 'This photo does not exist for this booking.');
  const file = await conditionPhotoFile(req.user, bookingId(req), photoId);
  res.sendFile(file.absolutePath, {
    dotfiles: 'deny',
    headers: {
      'Content-Type': file.mimeType,
      // Evidence is private: browsers and proxies must not keep or share copies.
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `inline; filename="${file.fileName}"`,
      // Lets anyone viewing the photo check it against the hash shown in the report.
      'X-Content-SHA256': file.sha256,
    },
  }, (error) => {
    if (!error) return;
    if (error.code === 'ENOENT') {
      console.error(`[condition] stored file missing for photo ${photoId}`);
      next(new AppError(404, 'PHOTO_FILE_MISSING', 'This photo is recorded, but its file is missing from storage. Contact an administrator.'));
    } else {
      next(error);
    }
  });
}
