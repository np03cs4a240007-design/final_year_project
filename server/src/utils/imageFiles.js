// Local image storage (development storage strategy, see README "Images").
// Files live under UPLOAD_DIR and are served at /uploads/<relative path>.
// The database stores only the relative path plus the detected type and size.
import { randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Identifies the image type from the file's first bytes ("magic numbers").
// The browser-supplied filename and Content-Type are never trusted.
export function detectImageType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// Resolves a stored relative path and refuses anything that escapes UPLOAD_DIR.
function absolutePath(relativePath) {
  const absolute = path.resolve(env.uploadDir, relativePath);
  if (!absolute.startsWith(env.uploadDir + path.sep)) throw new Error(`Refusing upload path outside UPLOAD_DIR: ${relativePath}`);
  return absolute;
}

// Saves the bytes under <folder>/<random>.<ext> and returns the relative path.
export async function saveImageFile(folder, buffer, mimeType) {
  const relativePath = `${folder}/${randomBytes(16).toString('hex')}.${EXTENSIONS[mimeType]}`;
  const absolute = absolutePath(relativePath);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, buffer, { flag: 'wx' });
  return relativePath;
}

export async function deleteImageFile(relativePath) {
  try {
    await unlink(absolutePath(relativePath));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export function publicUploadUrl(relativePath) {
  return `/uploads/${relativePath}`;
}
