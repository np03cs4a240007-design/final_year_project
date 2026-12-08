// Structural validation and metadata removal for uploaded JPEG, PNG and WebP images,
// without an image codec.
//
// inspectImage(buffer) parses the file's container structure (JPEG markers, PNG chunks with
// CRCs, WebP RIFF chunks), reads the pixel dimensions and returns
//   { mimeType, width, height, cleaned }   or   { error: 'reason' }
// `cleaned` is the same image with metadata segments removed: EXIF (which can hold GPS
// location, device serial numbers and capture time), XMP, IPTC and comments. Pixel data
// is not touched, so what was photographed is stored exactly as uploaded.
//
// LIMITS: this proves the file is a well-formed image container with sane dimensions; it
// does not decode the compressed pixels. A file can pass and still fail to render.
import { detectImageType } from './imageFiles.js';

export const MAX_DIMENSION = 12_000;
export const MAX_PIXELS = 50_000_000;

const fail = (error) => ({ error });

function checkDimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return 'it has no valid width and height';
  if (width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) return `it is larger than ${MAX_DIMENSION} pixels on a side`;
  return null;
}

// ---------------------------------------------------------------- JPEG

const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
// Kept: APP0 (JFIF), APP2 (ICC colour profile), APP14 (Adobe colour transform). Every other
// APPn segment and comments are dropped: APP1 is EXIF/XMP, APP13 is IPTC/Photoshop.
const JPEG_KEEP_APP = new Set([0xe0, 0xe2, 0xee]);

function inspectJpeg(buf) {
  const kept = [buf.subarray(0, 2)];
  let i = 2;
  let size = null;
  while (i < buf.length) {
    if (buf[i] !== 0xff) return fail('its JPEG structure is broken');
    while (buf[i] === 0xff) i += 1; // fill bytes
    const marker = buf[i];
    const markerStart = i - 1;
    i += 1;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // no length
    if (marker === 0x00 || marker === 0xd8 || marker === 0xd9 || marker === undefined) return fail('its JPEG structure is broken');
    if (i + 2 > buf.length) return fail('it is cut short');
    const length = buf.readUInt16BE(i);
    if (length < 2 || i + length > buf.length) return fail('it is cut short');
    if (JPEG_SOF.has(marker)) {
      if (length < 8) return fail('its JPEG structure is broken');
      size = { height: buf.readUInt16BE(i + 3), width: buf.readUInt16BE(i + 5) };
    }
    if (marker === 0xda) {
      // Start of scan: compressed data follows up to the end-of-image marker.
      if (!size) return fail('it has no image header');
      const rest = buf.subarray(markerStart);
      let end = buf.length;
      while (end > 0 && buf[end - 1] === 0x00) end -= 1; // tolerate zero padding
      if (end < 2 || buf[end - 2] !== 0xff || buf[end - 1] !== 0xd9 || end <= i + length) return fail('it is cut short');
      kept.push(rest.subarray(0, end - markerStart));
      const problem = checkDimensions(size.width, size.height);
      if (problem) return fail(problem);
      return { mimeType: 'image/jpeg', ...size, cleaned: Buffer.concat(kept) };
    }
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const drop = (isApp && !JPEG_KEEP_APP.has(marker)) || marker === 0xfe;
    if (!drop) kept.push(buf.subarray(markerStart, i + length));
    i += length;
  }
  return fail('it has no image data');
}

// ---------------------------------------------------------------- PNG

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// Text, timestamp and EXIF chunks; everything needed to draw the image is kept.
const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

function inspectPng(buf) {
  const kept = [buf.subarray(0, 8)];
  let i = 8;
  let size = null;
  let sawData = false;
  while (i + 12 <= buf.length) {
    const length = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    const end = i + 12 + length;
    if (end > buf.length) return fail('it is cut short');
    if (crc32(buf.subarray(i + 4, i + 8 + length)) !== buf.readUInt32BE(i + 8 + length)) return fail('its PNG data is corrupted');
    if (i === 8) {
      if (type !== 'IHDR' || length !== 13) return fail('it has no image header');
      size = { width: buf.readUInt32BE(i + 8), height: buf.readUInt32BE(i + 12) };
    }
    if (type === 'IDAT') sawData = true;
    if (!PNG_DROP.has(type)) kept.push(buf.subarray(i, end));
    i = end;
    if (type === 'IEND') {
      if (!sawData) return fail('it has no image data');
      const problem = checkDimensions(size.width, size.height);
      if (problem) return fail(problem);
      return { mimeType: 'image/png', ...size, cleaned: Buffer.concat(kept) };
    }
  }
  return fail('it is cut short');
}

// ---------------------------------------------------------------- WebP

const WEBP_DROP = new Set(['EXIF', 'XMP ']);

function inspectWebp(buf) {
  const declared = buf.readUInt32LE(4) + 8;
  if (declared > buf.length || declared < 20) return fail('it is cut short');
  const kept = [];
  let i = 12;
  let size = null;
  let vp8x = null;
  while (i + 8 <= declared) {
    const type = buf.toString('latin1', i, i + 4);
    const length = buf.readUInt32LE(i + 4);
    const padded = length + (length % 2);
    if (i + 8 + length > declared) return fail('it is cut short');
    const data = buf.subarray(i + 8, i + 8 + length);
    if (type === 'VP8X' && length >= 10) {
      size = { width: 1 + data.readUIntLE(4, 3), height: 1 + data.readUIntLE(7, 3) };
      vp8x = Buffer.from(buf.subarray(i, i + 8 + padded)); // copied: its flags are edited below
    } else if (type === 'VP8 ' && length >= 10 && !size) {
      if (data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) return fail('its WebP data is corrupted');
      size = { width: data.readUInt16LE(6) & 0x3fff, height: data.readUInt16LE(8) & 0x3fff };
    } else if (type === 'VP8L' && length >= 5 && !size) {
      if (data[0] !== 0x2f) return fail('its WebP data is corrupted');
      const bits = data.readUInt32LE(1);
      size = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (type === 'VP8X') kept.push(vp8x);
    else if (!WEBP_DROP.has(type)) kept.push(buf.subarray(i, Math.min(i + 8 + padded, declared)));
    i += 8 + padded;
  }
  if (!size) return fail('it has no image header');
  const problem = checkDimensions(size.width, size.height);
  if (problem) return fail(problem);
  if (vp8x) vp8x[8] &= ~(0x08 | 0x04); // clear the "has EXIF" and "has XMP" flags
  const body = Buffer.concat(kept);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return { mimeType: 'image/webp', ...size, cleaned: Buffer.concat([header, body]) };
}

export function inspectImage(buffer) {
  const mimeType = detectImageType(buffer);
  if (!mimeType) return fail('it is not a JPEG, PNG or WebP image');
  try {
    if (mimeType === 'image/jpeg') return inspectJpeg(buffer);
    if (mimeType === 'image/png') return inspectPng(buffer);
    return inspectWebp(buffer);
  } catch {
    return fail('its structure could not be read');
  }
}
