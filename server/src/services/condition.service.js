// Before-pickup and after-return condition reports.
//
// WHO
//   The booking's renter and the listing owner may each submit one report per stage. They
//   can read both parties' reports; administrators can read but not submit. Anyone else
//   gets 404, for the reports and for every photo.
//
// WHEN (the stage must be open; checked on the server against the QR handover records)
//   pickup  while the booking is approved and its pickup window is open (from
//           HANDOVER_PICKUP_EARLY_MINUTES before the start until the agreed end), and for
//           CONDITION_PICKUP_GRACE_MINUTES after the pickup was verified by QR.
//   return  while the item is out (status active; returns can be early), and for
//           CONDITION_RETURN_GRACE_HOURS after the return was verified by QR.
//   The client states which stage it is reporting; a report for a stage that is not open
//   is refused, never silently filed under another stage.
//
// IMMUTABILITY AND CORRECTIONS
//   There is no update or delete. A second report for the same stage gets 409. The person
//   who submitted a report may append an amendment (a note, optionally more photos) while
//   the same stage is open. Originals stay unchanged; every row carries its server time.
//
// FILES
//   Every photo is checked (type from content, structure, dimensions), stripped of
//   metadata such as EXIF GPS location, hashed (SHA-256) and stored under the private upload
//   folder. Files are written before the database transaction and deleted again if anything
//   fails, so no orphaned evidence files and no rows without files remain.
import { createHash } from 'node:crypto';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';
import { formatNepalTime } from '../utils/dates.js';
import { inspectImage } from '../utils/imageInspect.js';
import { deletePrivateFile, extensionFor, privateFilePath, savePrivateFile } from '../utils/privateFiles.js';
import { flagDepositForReview } from './deposit.service.js';
import { pickupWindow } from './handover.service.js';

export const MAX_PHOTOS_PER_SUBMISSION = 8;
export const CONDITION_DISCLAIMER = 'Condition reports record what the renter and the owner observed and photographed at the time. '
  + 'They are not, by themselves, proof of who caused any damage.';
const STAGE_WORDS = { pickup: 'before pickup', return: 'after return' };
const MINUTE_MS = 60_000;
const DAMAGE_GRADES = new Set(['damaged', 'unusable']);

// ---------------------------------------------------------------- errors

const notFound = () => new AppError(404, 'BOOKING_NOT_FOUND', 'This booking does not exist.');
const reportNotFound = () => new AppError(404, 'REPORT_NOT_FOUND', 'This condition report does not exist for this booking.');

function photoError(code, message) {
  return new AppError(400, code, message, [{ field: 'photos', message }]);
}

// ---------------------------------------------------------------- reads

async function loadBooking(db, bookingId, { lock = false } = {}) {
  if (lock) {
    // Global lock order: equipment, then booking. Shared locks: a report never changes the
    // booking, but must not interleave with a handover changing its status.
    const [refs] = await db.query('SELECT equipment_id FROM bookings WHERE id = ?', [bookingId]);
    if (refs.length === 0) return null;
    await db.query('SELECT id FROM equipment WHERE id = ? FOR SHARE', [refs[0].equipment_id]);
  }
  const [[booking]] = await db.query(
    `SELECT b.id, b.booking_reference, b.equipment_id, b.renter_id, b.status, b.start_at, b.end_at, e.owner_id
       FROM bookings b JOIN equipment e ON e.id = b.equipment_id
      WHERE b.id = ? ${lock ? 'FOR SHARE OF b' : ''}`,
    [bookingId],
  );
  return booking ?? null;
}

function partyRole(user, booking) {
  if (user.id === booking.renter_id) return 'renter';
  if (user.id === booking.owner_id) return 'owner';
  if (user.role === 'admin') return 'admin';
  return null;
}

async function handoverTimes(db, bookingId, { lock = false } = {}) {
  const [rows] = await db.query(`SELECT stage, verified_at FROM handover_events WHERE booking_id = ? ${lock ? 'FOR SHARE' : ''}`, [bookingId]);
  return Object.fromEntries(rows.map((row) => [row.stage, row.verified_at]));
}

async function databaseNow(db) {
  const [[row]] = await db.query('SELECT UTC_TIMESTAMP(3) AS now');
  return row.now;
}

// Whether a stage is open for reports now: { open, opensAt, closesAt, reason }.
export function stageWindow(booking, stage, handovers, now) {
  const closed = (reason, extra = {}) => ({ open: false, opensAt: null, closesAt: null, reason, ...extra });
  if (stage === 'pickup') {
    if (handovers.pickup) {
      const closesAt = new Date(handovers.pickup.getTime() + env.conditionPickupGraceMinutes * MINUTE_MS);
      return now < closesAt
        ? { open: true, opensAt: null, closesAt, reason: null }
        : closed(`The before-pickup report could be added until ${formatNepalTime(closesAt)}, ${env.conditionPickupGraceMinutes} minutes after the pickup was verified.`, { closesAt });
    }
    if (booking.status !== 'approved') return closed(`This booking is ${booking.status}, so no before-pickup report can be added.`);
    const { opensAt, closesAt } = pickupWindow(booking);
    if (now < opensAt) return closed(`Before-pickup reports open at ${formatNepalTime(opensAt)}, when the pickup window opens.`, { opensAt });
    if (now >= closesAt) return closed('The rental period ended without a pickup, so no before-pickup report can be added.');
    return { open: true, opensAt, closesAt: null, reason: null };
  }
  if (booking.status === 'active') return { open: true, opensAt: null, closesAt: null, reason: null };
  if (handovers.return) {
    const closesAt = new Date(handovers.return.getTime() + env.conditionReturnGraceHours * 60 * MINUTE_MS);
    return now < closesAt
      ? { open: true, opensAt: null, closesAt, reason: null }
      : closed(`The after-return report could be added until ${formatNepalTime(closesAt)}, ${env.conditionReturnGraceHours} hours after the return was verified.`, { closesAt });
  }
  if (booking.status === 'approved') return closed('After-return reports open once the pickup has been verified.');
  return closed(`This booking is ${booking.status}, so no after-return report can be added.`);
}

function photoUrl(bookingId, photoId) {
  return `/api/bookings/${bookingId}/condition-photos/${photoId}`;
}

function mapPhoto(bookingId, row) {
  return {
    id: row.id,
    url: photoUrl(bookingId, row.id),
    mimeType: row.mime_type,
    width: row.width,
    height: row.height,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    addedAt: row.created_at,
  };
}

async function loadReports(db, booking, handovers) {
  const [reports] = await db.query(
    `SELECT r.*, p.full_name FROM condition_reports r JOIN user_profiles p ON p.user_id = r.submitted_by
      WHERE r.booking_id = ? ORDER BY r.created_at, r.id`,
    [booking.id],
  );
  if (reports.length === 0) return [];
  const ids = reports.map((report) => report.id);
  const [photos] = await db.query('SELECT * FROM condition_report_photos WHERE report_id IN (?) ORDER BY sort_order, id', [ids]);
  const [amendments] = await db.query('SELECT * FROM condition_report_amendments WHERE report_id IN (?) ORDER BY created_at, id', [ids]);

  return reports.map((report) => {
    const handoverAt = handovers[report.stage] ?? null;
    return {
      id: report.id,
      stage: report.stage,
      submittedBy: { role: report.submitter_role, fullName: report.full_name },
      conditionGrade: report.condition_grade,
      notes: report.notes,
      bookingStatusAtSubmission: report.booking_status,
      submittedAt: report.created_at,
      // Minutes from the QR handover of this stage (negative = before it). Null if none yet.
      minutesFromHandover: handoverAt ? Math.round((report.created_at - handoverAt) / MINUTE_MS) : null,
      // Exact order (a report seconds before the handover rounds to 0 minutes).
      recordedBeforeHandover: handoverAt ? report.created_at < handoverAt : null,
      photos: photos.filter((p) => p.report_id === report.id && p.amendment_id === null).map((p) => mapPhoto(booking.id, p)),
      amendments: amendments.filter((a) => a.report_id === report.id).map((a) => ({
        id: a.id,
        note: a.note,
        addedAt: a.created_at,
        photos: photos.filter((p) => p.amendment_id === a.id).map((p) => mapPhoto(booking.id, p)),
      })),
    };
  });
}

// GET /bookings/:id/condition-reports
export async function getConditionReports(user, bookingId) {
  const booking = await loadBooking(pool, bookingId);
  const role = booking ? partyRole(user, booking) : null;
  if (!role) throw notFound();
  const handovers = await handoverTimes(pool, booking.id);
  const now = await databaseNow(pool);
  const reports = await loadReports(pool, booking, handovers);

  const stages = {};
  for (const stage of ['pickup', 'return']) {
    const window = stageWindow(booking, stage, handovers, now);
    const of = (party) => reports.find((r) => r.stage === stage && r.submittedBy.role === party) ?? null;
    const mine = role === 'renter' || role === 'owner' ? of(role) : null;
    stages[stage] = {
      window,
      handoverVerifiedAt: handovers[stage] ?? null,
      // null means missing: nothing was recorded by that person for this stage.
      reports: { owner: of('owner'), renter: of('renter') },
      canSubmit: (role === 'renter' || role === 'owner') && window.open && !mine,
      canAmend: Boolean(mine) && window.open,
    };
  }
  return { bookingId: booking.id, reference: booking.booking_reference, bookingStatus: booking.status, viewerRole: role, disclaimer: CONDITION_DISCLAIMER, stages };
}

// Condition entries for the booking timeline (merged with status changes by the caller).
export async function conditionHistory(db, bookingId) {
  const [reports] = await db.query(
    `SELECT r.id, r.stage, r.submitter_role, r.condition_grade, r.created_at,
            (SELECT COUNT(*) FROM condition_report_photos p WHERE p.report_id = r.id AND p.amendment_id IS NULL) AS photo_count
       FROM condition_reports r WHERE r.booking_id = ?`,
    [bookingId],
  );
  const [amendments] = await db.query(
    `SELECT a.created_at, r.stage, r.submitter_role,
            (SELECT COUNT(*) FROM condition_report_photos p WHERE p.amendment_id = a.id) AS photo_count
       FROM condition_report_amendments a JOIN condition_reports r ON r.id = a.report_id WHERE r.booking_id = ?`,
    [bookingId],
  );
  const photos = (n) => `${n} photo${Number(n) === 1 ? '' : 's'}`;
  return [
    ...reports.map((r) => ({
      kind: 'condition_report', stage: r.stage, by: r.submitter_role, at: r.created_at,
      note: `Condition ${STAGE_WORDS[r.stage]} recorded: ${r.condition_grade}, ${photos(r.photo_count)}.`,
    })),
    ...amendments.map((a) => ({
      kind: 'condition_amendment', stage: a.stage, by: a.submitter_role, at: a.created_at,
      note: `Correction added to the ${STAGE_WORDS[a.stage]} report${Number(a.photo_count) ? `, ${photos(a.photo_count)}` : ''}. The original is unchanged.`,
    })),
  ];
}

// ---------------------------------------------------------------- photos

// Checks every file before anything is stored. Returns [{ cleaned, mimeType, width, height, sha256 }].
function checkPhotos(files, { required }) {
  if (!files || files.length === 0) {
    if (required) throw photoError('NO_PHOTOS', 'Add at least one photo of the equipment.');
    return [];
  }
  const checked = files.map((file) => ({ file, result: inspectImage(file.buffer) }));
  const bad = checked.filter(({ result }) => result.error);
  if (bad.length > 0) {
    const list = bad.map(({ file, result }) => `${file.originalname || 'a file'} (${result.error})`).join('; ');
    const allWrongType = bad.every(({ result }) => result.error.startsWith('it is not a JPEG'));
    throw photoError(allWrongType ? 'UNSUPPORTED_FILE_TYPE' : 'INVALID_IMAGE', `Only complete JPEG, PNG or WebP photos can be uploaded. Not accepted: ${list}.`);
  }
  return checked.map(({ result }) => ({
    cleaned: result.cleaned,
    mimeType: result.mimeType,
    width: result.width,
    height: result.height,
    sha256: createHash('sha256').update(result.cleaned).digest('hex'),
  }));
}

async function storePhotos(bookingId, photos) {
  const saved = [];
  try {
    for (const photo of photos) {
      saved.push({ ...photo, storageKey: await savePrivateFile(`condition-reports/${bookingId}`, photo.cleaned, photo.mimeType) });
    }
    return saved;
  } catch (error) {
    await removeFiles(saved);
    throw error;
  }
}

async function removeFiles(saved) {
  await Promise.all(saved.map((photo) => deletePrivateFile(photo.storageKey).catch(() => {})));
}

async function insertPhotos(conn, reportId, amendmentId, saved, now, firstSortOrder = 0) {
  let sortOrder = firstSortOrder;
  for (const photo of saved) {
    await conn.query(
      `INSERT INTO condition_report_photos (report_id, amendment_id, storage_key, mime_type, size_bytes, width, height, sha256, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [reportId, amendmentId, photo.storageKey, photo.mimeType, photo.cleaned.length, photo.width, photo.height, photo.sha256, sortOrder, now],
    );
    sortOrder += 1;
  }
}

// Common checks for submitting to a stage. Returns { booking, role, now, handovers }.
async function checkCanReport(db, user, bookingId, stage, { lock = false } = {}) {
  const booking = await loadBooking(db, bookingId, { lock });
  const role = booking ? partyRole(user, booking) : null;
  if (!role) throw notFound();
  if (role === 'admin') {
    throw new AppError(403, 'CONDITION_PARTIES_ONLY', 'Only the renter and the owner of the equipment record its condition. Administrators can read reports.');
  }
  const handovers = await handoverTimes(db, booking.id, { lock });
  const now = await databaseNow(db);
  const window = stageWindow(booking, stage, handovers, now);
  if (!window.open) {
    throw new AppError(409, 'CONDITION_STAGE_CLOSED', window.reason, [{ field: 'stage', message: window.reason }], { stage });
  }
  return { booking, role, now, handovers };
}

// ---------------------------------------------------------------- submit

// POST /bookings/:id/condition-reports. input: { stage, conditionGrade, notes }; files from multer.
export async function submitConditionReport(user, bookingId, input, files) {
  const photos = checkPhotos(files, { required: true });
  // Refuse non-parties, closed stages and repeat submissions before any file is written.
  await checkCanReport(pool, user, bookingId, input.stage);
  const [[earlier]] = await pool.query(
    'SELECT id FROM condition_reports WHERE booking_id = ? AND stage = ? AND submitted_by = ?', [bookingId, input.stage, user.id],
  );
  if (earlier) throw alreadySubmitted(earlier.id, input.stage);

  const saved = await storePhotos(bookingId, photos);
  try {
    const reportId = await withTransaction(async (conn) => {
      const { booking, role, now } = await checkCanReport(conn, user, bookingId, input.stage, { lock: true });
      const [existing] = await conn.query(
        'SELECT id FROM condition_reports WHERE booking_id = ? AND stage = ? AND submitted_by = ? FOR UPDATE',
        [booking.id, input.stage, user.id],
      );
      if (existing.length > 0) throw alreadySubmitted(existing[0].id, input.stage);

      let result;
      try {
        [result] = await conn.query(
          `INSERT INTO condition_reports (booking_id, equipment_id, stage, submitted_by, submitter_role, condition_grade, notes, booking_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [booking.id, booking.equipment_id, input.stage, user.id, role, input.conditionGrade, input.notes, booking.status, now],
        );
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') throw alreadySubmitted(null, input.stage);
        throw error;
      }
      await insertPhotos(conn, result.insertId, null, saved, now);
      // Damage seen at return puts a held deposit under review (nothing is deducted automatically).
      if (input.stage === 'return' && DAMAGE_GRADES.has(input.conditionGrade)) {
        await flagDepositForReview(conn, { bookingId: booking.id, reportId: result.insertId, grade: input.conditionGrade, notes: input.notes, user, role });
      }
      return result.insertId;
    });
    return reportById(user, bookingId, reportId);
  } catch (error) {
    await removeFiles(saved);
    throw error;
  }
}

function alreadySubmitted(reportId, stage) {
  return new AppError(409, 'CONDITION_REPORT_EXISTS',
    `You have already submitted your ${STAGE_WORDS[stage]} report. Submitted reports are never replaced; add a correction to it instead.`,
    undefined, reportId ? { reportId } : undefined);
}

// POST /bookings/:id/condition-reports/:reportId/amendments. input: { note }; photos optional.
export async function addConditionAmendment(user, bookingId, reportId, input, files) {
  const photos = checkPhotos(files, { required: false });

  const precheck = async (db, lock) => {
    const [[report]] = await db.query(
      `SELECT id, stage, submitted_by FROM condition_reports WHERE id = ? AND booking_id = ? ${lock ? 'FOR UPDATE' : ''}`,
      [reportId, bookingId],
    );
    const booking = await loadBooking(db, bookingId);
    if (!booking || !partyRole(user, booking)) throw notFound();
    if (!report) throw reportNotFound(); // includes a report id from a different booking
    if (report.submitted_by !== user.id) {
      throw new AppError(403, 'CONDITION_REPORT_NOT_YOURS', 'Only the person who submitted a report can add a correction to it.');
    }
    return report;
  };

  const { stage } = await precheck(pool, false);
  await checkCanReport(pool, user, bookingId, stage);

  const saved = await storePhotos(bookingId, photos);
  try {
    await withTransaction(async (conn) => {
      const { now } = await checkCanReport(conn, user, bookingId, stage, { lock: true });
      const report = await precheck(conn, true);
      const [result] = await conn.query(
        'INSERT INTO condition_report_amendments (report_id, author_id, note, created_at) VALUES (?, ?, ?, ?)',
        [report.id, user.id, input.note, now],
      );
      const [[{ next }]] = await conn.query('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM condition_report_photos WHERE report_id = ?', [report.id]);
      await insertPhotos(conn, report.id, result.insertId, saved, now, Number(next));
    });
    return reportById(user, bookingId, reportId);
  } catch (error) {
    await removeFiles(saved);
    throw error;
  }
}

async function reportById(user, bookingId, reportId) {
  const booking = await loadBooking(pool, bookingId);
  const reports = await loadReports(pool, booking, await handoverTimes(pool, bookingId));
  return reports.find((report) => report.id === reportId);
}

// GET /bookings/:id/condition-photos/:photoId. The photo must belong to a report of THIS
// booking, and the viewer must be its renter, the listing owner or an administrator.
export async function conditionPhotoFile(user, bookingId, photoId) {
  const booking = await loadBooking(pool, bookingId);
  if (!booking || !partyRole(user, booking)) throw notFound();
  const [[photo]] = await pool.query(
    `SELECT p.id, p.storage_key, p.mime_type, p.sha256 FROM condition_report_photos p
       JOIN condition_reports r ON r.id = p.report_id
      WHERE p.id = ? AND r.booking_id = ?`,
    [photoId, bookingId],
  );
  if (!photo) throw new AppError(404, 'PHOTO_NOT_FOUND', 'This photo does not exist for this booking.');
  return {
    absolutePath: privateFilePath(photo.storage_key),
    mimeType: photo.mime_type,
    sha256: photo.sha256,
    fileName: `${booking.booking_reference}-condition-${photo.id}.${extensionFor(photo.mime_type)}`,
  };
}
