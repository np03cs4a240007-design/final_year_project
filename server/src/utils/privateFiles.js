// Private file storage (condition-report evidence). Files live under PRIVATE_UPLOAD_DIR,
// which is never served statically; the API streams a file only after checking that the
// viewer may see it. The database stores the relative path, which is never sent to clients.
import { randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// Resolves a stored relative path and refuses anything that escapes PRIVATE_UPLOAD_DIR.
export function privateFilePath(relativePath) {
  const absolute = path.resolve(env.privateUploadDir, relativePath);
  if (!absolute.startsWith(env.privateUploadDir + path.sep)) throw new Error('Refusing a private file path outside PRIVATE_UPLOAD_DIR.');
  return absolute;
}

// Saves the bytes under <folder>/<random>.<ext> (never overwriting) and returns the relative path.
export async function savePrivateFile(folder, buffer, mimeType) {
  const relativePath = `${folder}/${randomBytes(16).toString('hex')}.${EXTENSIONS[mimeType]}`;
  const absolute = privateFilePath(relativePath);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, buffer, { flag: 'wx' });
  return relativePath;
}

export async function deletePrivateFile(relativePath) {
  try {
    await unlink(privateFilePath(relativePath));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export function extensionFor(mimeType) {
  return EXTENSIONS[mimeType];
}
