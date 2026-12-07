// Validates req.body against a Zod schema and replaces it with the parsed (trimmed,
// normalised, unknown-key-free) result. Failures become a 400 with per-field details:
//   { error: { code: 'VALIDATION_ERROR', message, details: [{ field, message }] } }
import { AppError } from '../utils/AppError.js';

function toFieldErrors(issues) {
  return issues.flatMap((issue) => {
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({ field: key, message: 'This field cannot be set.' }));
    }
    return [{ field: issue.path.join('.') || null, message: issue.message }];
  });
}

// Query strings are validated into req.validatedQuery (req.query itself is left untouched).
export function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query ?? {});
    if (!result.success) {
      return next(new AppError(400, 'VALIDATION_ERROR', 'Some filters need attention.', toFieldErrors(result.error.issues)));
    }
    req.validatedQuery = result.data;
    return next();
  };
}

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      return next(new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', toFieldErrors(result.error.issues)));
    }
    req.body = result.data;
    return next();
  };
}
