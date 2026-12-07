// Central error handler. Every error response has the same shape:
//   { "error": { "code": "SOME_CODE", "message": "Human readable", "details": ... } }
// Unexpected errors are logged on the server and returned as a generic 500,
// so internal details (SQL, stack traces) never reach the client.
import { AppError } from '../utils/AppError.js';

// Express identifies error handlers by their 4 arguments, so `next` must stay in the signature.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: { ...err.extra, code: err.code, message: err.message, details: err.details },
    });
  }

  // Errors raised by express.json() (malformed JSON, body too large).
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { code: 'INVALID_JSON', message: 'The request body is not valid JSON.' },
    });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large.' },
    });
  }

  // Errors raised by multer while receiving photo uploads.
  if (err.name === 'MulterError') {
    const known = {
      LIMIT_FILE_SIZE: [413, 'FILE_TOO_LARGE', 'Each photo must be 5 MB or smaller.'],
      LIMIT_FILE_COUNT: [400, 'TOO_MANY_PHOTOS', 'Upload at most 8 photos at a time.'],
      LIMIT_UNEXPECTED_FILE: [400, 'UNEXPECTED_FILE_FIELD', 'Send photos in the "photos" form field (at most 8 at a time).'],
      LIMIT_FIELD_COUNT: [400, 'UNEXPECTED_FIELD', 'The upload contains more form fields than this endpoint accepts.'],
      LIMIT_FIELD_VALUE: [400, 'FIELD_TOO_LONG', 'A text field in the upload is too long.'],
    };
    const [status, code, message] = known[err.code] ?? [400, 'UPLOAD_FAILED', 'The upload could not be processed.'];
    return res.status(status).json({ error: { code, message, details: [{ field: 'photos', message }] } });
  }

  // The path only: query strings can hold a searcher's location or search text.
  console.error(`[error] ${req.method} ${req.originalUrl.split('?')[0]}`, err);
  return res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on the server. Please try again.' },
  });
}
