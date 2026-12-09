// Listing photos: validation, storage and removal.
import { pool } from '../db/pool.js';
import { AppError } from '../utils/AppError.js';
import { deleteImageFile, detectImageType, publicUploadUrl, saveImageFile } from '../utils/imageFiles.js';
import { inspectImage } from '../utils/imageInspect.js';
import { lockListingForChange } from './equipment.service.js';

export const MAX_IMAGES_PER_LISTING = 8;

function photoError(statusCode, code, message) {
  return new AppError(statusCode, code, message, [{ field: 'photos', message }]);
}

async function listImages(db, equipmentId) {
  const [rows] = await db.query(
    'SELECT id, file_path, alt_text, mime_type, file_size_bytes FROM equipment_images WHERE equipment_id = ? ORDER BY sort_order, id',
    [equipmentId],
  );
  return rows.map((row) => ({
    id: row.id,
    url: publicUploadUrl(row.file_path),
    altText: row.alt_text,
    mimeType: row.mime_type,
    sizeBytes: row.file_size_bytes,
  }));
}

// All files are checked before anything is stored: either every photo is saved or none is.
export async function addListingImages(user, equipmentId, files) {
  if (!files || files.length === 0) {
    throw photoError(400, 'NO_PHOTOS', 'Choose at least one photo to upload.');
  }

  // Listing photos are public, so each one is checked from its content (type, structure,
  // dimensions) and stripped of metadata such as EXIF GPS location before it is stored.
  const inspected = files.map((file) => ({ file, result: inspectImage(file.buffer) }));
  const wrongType = inspected.filter(({ file }) => !detectImageType(file.buffer));
  if (wrongType.length > 0) {
    throw photoError(400, 'UNSUPPORTED_FILE_TYPE', `Only JPEG, PNG or WebP photos can be uploaded. Not accepted: ${wrongType.map((e) => e.file.originalname).join(', ')}.`);
  }
  const broken = inspected.filter(({ result }) => result.error);
  if (broken.length > 0) {
    throw photoError(400, 'INVALID_IMAGE', `These files are not complete images: ${broken.map(({ file, result }) => `${file.originalname} (${result.error})`).join('; ')}.`);
  }
  const detected = inspected.map(({ file, result }) => ({ file, mimeType: result.mimeType, bytes: result.cleaned }));

  const savedPaths = [];
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const listing = await lockListingForChange(conn, equipmentId, user);

    const [[{ total, maxSort }]] = await conn.query(
      'SELECT COUNT(*) AS total, COALESCE(MAX(sort_order), -1) AS maxSort FROM equipment_images WHERE equipment_id = ?',
      [equipmentId],
    );
    if (Number(total) + files.length > MAX_IMAGES_PER_LISTING) {
      const remaining = MAX_IMAGES_PER_LISTING - Number(total);
      throw photoError(400, 'TOO_MANY_PHOTOS', `A listing can have at most ${MAX_IMAGES_PER_LISTING} photos. You can add ${remaining} more.`);
    }

    let sortOrder = Number(maxSort);
    for (const { mimeType, bytes } of detected) {
      const relativePath = await saveImageFile(`equipment/${listing.id}`, bytes, mimeType);
      savedPaths.push(relativePath);
      sortOrder += 1;
      await conn.query(
        `INSERT INTO equipment_images (equipment_id, file_path, mime_type, file_size_bytes, alt_text, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [listing.id, relativePath, mimeType, bytes.length, listing.title, sortOrder],
      );
    }

    await conn.commit();
    return listImages(pool, equipmentId);
  } catch (error) {
    await conn.rollback();
    // Remove files written before the failure so no orphaned files remain.
    await Promise.all(savedPaths.map((relativePath) => deleteImageFile(relativePath).catch(() => {})));
    throw error;
  } finally {
    conn.release();
  }
}

export async function removeListingImage(user, equipmentId, imageId) {
  const conn = await pool.getConnection();
  let filePath;
  try {
    await conn.beginTransaction();
    const listing = await lockListingForChange(conn, equipmentId, user);

    const [rows] = await conn.query('SELECT file_path FROM equipment_images WHERE id = ? AND equipment_id = ?', [imageId, equipmentId]);
    if (rows.length === 0) throw new AppError(404, 'PHOTO_NOT_FOUND', 'This photo does not exist.');
    filePath = rows[0].file_path;

    if (listing.status === 'active') {
      const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM equipment_images WHERE equipment_id = ?', [equipmentId]);
      if (Number(total) <= 1) {
        throw new AppError(409, 'LAST_PHOTO', 'A published listing needs at least one photo. Add another photo first, or deactivate the listing.');
      }
    }

    await conn.query('DELETE FROM equipment_images WHERE id = ?', [imageId]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  // The file is removed only after the database change is committed.
  await deleteImageFile(filePath);
  return listImages(pool, equipmentId);
}
