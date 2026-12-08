import { AppError } from './AppError.js';

// Parses a numeric route parameter such as :id. Anything that is not a positive
// integer is treated as "not found" rather than leaking a validation error.
export function parseId(value, notFoundMessage = 'Not found.') {
  const id = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(id) || id <= 0) {
    throw new AppError(404, 'NOT_FOUND', notFoundMessage);
  }
  return id;
}
