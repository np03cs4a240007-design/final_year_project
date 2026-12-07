// Builds the Express application without starting a server, so tests can use it directly.
import { existsSync } from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { createApiRouter } from './routes/index.js';

// Content Security Policy for the built frontend when this server delivers it:
//   images   own origin, data: (QR codes) and blob: (photo previews before upload)
//   styles   own origin, Google Fonts' stylesheet, and inline style attributes React sets
//   fonts    Google Fonts
//   media    own origin and blob: (the camera preview while scanning a QR code)
//   map tiles  the tile server's origin (MAP_TILE_ORIGIN), when the built frontend uses one
const CSP_DIRECTIVES = {
  defaultSrc: ["'self'"],
  imgSrc: ["'self'", 'data:', 'blob:', ...(env.mapTileOrigin ? [env.mapTileOrigin] : [])],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  fontSrc: ["'self'", 'https://fonts.gstatic.com'],
  mediaSrc: ["'self'", 'blob:'],
  connectSrc: ["'self'"],
  objectSrc: ["'none'"],
  frameAncestors: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
};

// options.rateLimits: override rate limits (used by tests).
export function createApp(options = {}) {
  const app = express();

  // Behind a reverse proxy (nginx, a PaaS router), req.ip must come from X-Forwarded-For,
  // or every visitor shares the proxy's address and rate limits block everyone at once.
  if (env.trustProxy !== false) app.set('trust proxy', env.trustProxy);

  app.use(helmet({ contentSecurityPolicy: { directives: CSP_DIRECTIVES } }));
  // The QR scanner needs the camera; "Use my location" on the map needs geolocation (the
  // browser still asks the person first). Nothing needs the microphone.
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self)');
    next();
  });
  app.use(cors({ origin: env.clientOrigin, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use('/api', createApiRouter(options));

  // Uploaded photos. Names are random and types were verified on upload;
  // helmet's nosniff header stops browsers from reinterpreting them.
  app.use('/uploads', express.static(env.uploadDir, { index: false, dotfiles: 'deny', maxAge: '7d' }));

  // Optional single-server deployment: serve the built frontend (client/dist) and send
  // index.html for any other GET so client-side routes such as /bookings/12 load directly.
  const clientDist = options.clientDistDir ?? env.clientDistDir;
  if (clientDist && existsSync(path.join(clientDist, 'index.html'))) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/|uploads\/).*/, (req, res) => {
      res.set('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
