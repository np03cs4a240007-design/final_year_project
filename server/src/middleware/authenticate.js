// Authentication and role-based authorisation.
//
// loadSession  runs on every /api request: if a valid session cookie is present it sets
//              req.user = { id, email, role, accountStatus } and req.sessionToken.
// requireAuth  rejects requests without a signed-in, non-suspended user (401 / 403).
// requireRole  additionally requires one of the given roles (403 otherwise).
//
// Roles come from the database on every request, never from the client.
import {
  SESSION_COOKIE,
  clearSessionCookieOptions,
  findSessionUser,
} from '../services/session.service.js';
import { AppError } from '../utils/AppError.js';

export async function loadSession(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return next();

  try {
    const user = await findSessionUser(token);
    if (user) {
      req.user = user;
      req.sessionToken = token;
    } else {
      // Expired or revoked: remove the stale cookie from the browser.
      res.clearCookie(SESSION_COOKIE, clearSessionCookieOptions);
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return next(new AppError(401, 'AUTH_REQUIRED', 'Log in to continue.'));
  }
  if (req.user.accountStatus === 'suspended') {
    return next(new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. Contact an EquipShare administrator.'));
  }
  return next();
}

// Usage: router.get('/admin/users', requireRole('admin'), handler)
export function requireRole(...roles) {
  const checkRole = (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'Your account does not have permission to do this.'));
    }
    return next();
  };
  return [requireAuth, checkRole];
}
