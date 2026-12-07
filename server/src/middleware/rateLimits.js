// Rate limits for authentication and handover endpoints, keyed by client IP.
// Limiters are created per app instance so tests can use small limits in isolation.
import rateLimit from 'express-rate-limit';
import { AppError } from '../utils/AppError.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

function limiter({ windowMs, limit, skipSuccessfulRequests, message }) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) => next(new AppError(429, 'TOO_MANY_ATTEMPTS', message)),
  });
}

export function createAuthRateLimits({
  loginLimit = 10, registerLimit = 20, passwordLimit = 10, handoverLimit = 30, handoverCodeLimit = 30, bookingRequestLimit = 60, reportLimit = 20, placeSearchLimit = 30,
} = {}) {
  return {
    // Only failed attempts count, so a person who logs in successfully is not slowed down.
    login: limiter({
      windowMs: FIFTEEN_MINUTES,
      limit: loginLimit,
      skipSuccessfulRequests: true,
      message: 'Too many unsuccessful log-in attempts. Wait 15 minutes and try again.',
    }),
    register: limiter({
      windowMs: ONE_HOUR,
      limit: registerLimit,
      skipSuccessfulRequests: false,
      message: 'Too many accounts have been created from this network. Try again later.',
    }),
    // Protects the current-password check from guessing by someone holding a session.
    password: limiter({
      windowMs: FIFTEEN_MINUTES,
      limit: passwordLimit,
      skipSuccessfulRequests: true,
      message: 'Too many unsuccessful password change attempts. Wait 15 minutes and try again.',
    }),
    // Refused handover scans and codes (on top of the per-code limit of wrong manual codes).
    handover: limiter({
      windowMs: FIFTEEN_MINUTES,
      limit: handoverLimit,
      skipSuccessfulRequests: true,
      message: 'Too many refused handover codes from this device. Wait 15 minutes and try again.',
    }),
    // Opening new handover codes (each one replaces the previous code).
    handoverCode: limiter({
      windowMs: FIFTEEN_MINUTES,
      limit: handoverCodeLimit,
      skipSuccessfulRequests: false,
      message: 'Too many handover codes opened. Wait a few minutes and use the code on your screen.',
    }),
    // Booking requests hold a listing's dates while pending, so mass requests could block
    // other renters; this caps them per network.
    bookingRequest: limiter({
      windowMs: ONE_HOUR,
      limit: bookingRequestLimit,
      skipSuccessfulRequests: false,
      message: 'Too many booking requests from this network. Try again later.',
    }),
    report: limiter({
      windowMs: ONE_HOUR,
      limit: reportLimit,
      skipSuccessfulRequests: false,
      message: 'Too many reports sent from this network. Try again later, or add details to a report you already sent.',
    }),
    // Place searches are forwarded to a shared geocoding service with strict usage limits.
    placeSearch: limiter({
      windowMs: FIFTEEN_MINUTES,
      limit: placeSearchLimit,
      skipSuccessfulRequests: false,
      message: 'Too many place searches from this network. Wait a few minutes, or choose a city from the list.',
    }),
  };
}
