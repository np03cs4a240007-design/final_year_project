// Express 4 does not catch rejected promises from async route handlers.
// Wrapping a handler forwards any thrown error to the central error handler.
export function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}
