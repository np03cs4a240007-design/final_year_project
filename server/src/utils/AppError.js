// An expected, client-facing error with an HTTP status and a stable machine-readable code.
// Throw it from services/controllers; the central error handler turns it into JSON.
// `details` holds field-level messages; `extra` holds additional safe data for the client
// (for example the conflicting periods of a rejected booking request).
export class AppError extends Error {
  constructor(statusCode, code, message, details = undefined, extra = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.extra = extra;
  }
}
