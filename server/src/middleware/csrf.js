// Cross-site request forgery protection for cookie-based sessions. Three layers:
// 1. The session cookie is SameSite=Lax, so browsers do not send it on cross-site POSTs.
// 2. checkOrigin: state-changing requests that carry a browser Origin header must come
//    from CLIENT_ORIGIN. This also covers login/register, which have no session yet.
// 3. requireCsrf: state-changing requests made with a session must include the
//    X-CSRF-Token header returned by /api/auth/login, /register and /me.
import { env } from '../config/env.js';
import { isValidCsrfToken } from '../services/session.service.js';
import { AppError } from '../utils/AppError.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function checkOrigin(req, res, next) {
  const origin = req.get('origin');
  if (SAFE_METHODS.has(req.method) || !origin || origin === env.clientOrigin) return next();
  return next(new AppError(403, 'ORIGIN_NOT_ALLOWED', 'This request came from a site that is not allowed to use EquipShare.'));
}

export function requireCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method) || !req.sessionToken) return next();
  if (isValidCsrfToken(req.sessionToken, req.get('x-csrf-token'))) return next();
  return next(new AppError(403, 'CSRF_INVALID', 'Your security token is missing or out of date. Refresh the page and try again.'));
}
