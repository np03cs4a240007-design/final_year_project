// Loads and validates environment variables once, so the rest of the code
// reads configuration from a single frozen object instead of process.env.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const envFile = path.join(serverRoot, '.env');

if (existsSync(envFile)) {
  dotenv.config({ path: envFile });
} else if (process.env.NODE_ENV !== 'production') {
  console.warn(`[config] ${envFile} not found. Copy server/.env.example to server/.env.`);
}

const missing = [];

function required(name) {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') missing.push(name);
  return value?.trim();
}

function integer(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`[config] ${name} must be a positive integer, received "${raw}".`);
  }
  return value;
}

const dbName = required('DB_NAME');
const dbUser = required('DB_USER');
const sessionSecret = required('SESSION_SECRET');

if (missing.length > 0) {
  throw new Error(`[config] Missing required environment variables: ${missing.join(', ')}. See server/.env.example.`);
}

const PLACEHOLDER_SECRET = 'replace-with-a-long-random-string';
if (process.env.NODE_ENV === 'production' && (sessionSecret === PLACEHOLDER_SECRET || sessionSecret.length < 32)) {
  throw new Error('[config] SESSION_SECRET must be a random value of at least 32 characters in production.');
}

// The database name is used as an identifier in CREATE/DROP DATABASE, so restrict it.
if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
  throw new Error('[config] DB_NAME may only contain letters, numbers and underscores.');
}

// Public images (listing photos) are served at /uploads. Private files (condition-report
// evidence) live elsewhere and are only ever streamed through an authorised API endpoint,
// so the private folder must never sit inside the public one.
const uploadDir = path.resolve(serverRoot, process.env.UPLOAD_DIR ?? 'uploads');
const privateUploadDir = path.resolve(serverRoot, process.env.PRIVATE_UPLOAD_DIR ?? 'private-uploads');
if (privateUploadDir === uploadDir || privateUploadDir.startsWith(uploadDir + path.sep)) {
  throw new Error('[config] PRIVATE_UPLOAD_DIR must not be UPLOAD_DIR or a folder inside it (that folder is public).');
}

// TRUST_PROXY: unset/false (direct), true, a hop count ("1"), or an Express preset such as
// "loopback". Only set it when a reverse proxy you control sits in front of the server.
function trustProxySetting(raw) {
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return true;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}

export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: integer('PORT', 4000),
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  trustProxy: trustProxySetting(process.env.TRUST_PROXY),
  // Optional: a built frontend (client/dist) for this server to deliver in production.
  clientDistDir: process.env.CLIENT_DIST_DIR ? path.resolve(serverRoot, process.env.CLIENT_DIST_DIR) : null,
  db: Object.freeze({
    host: process.env.DB_HOST ?? 'localhost',
    port: integer('DB_PORT', 3306),
    user: dbUser,
    // An empty password is allowed for local development installs.
    password: process.env.DB_PASSWORD ?? '',
    name: dbName,
    connectionLimit: integer('DB_CONNECTION_LIMIT', 10),
  }),
  // Simulated payment records are for demonstrations; production defaults to off.
  paymentSimulationEnabled: (process.env.PAYMENT_SIMULATION_ENABLED ?? (process.env.NODE_ENV === 'production' ? 'false' : 'true')) === 'true',
  // QR handover: how long a code stays valid, and how early before the agreed start pickup may happen.
  handoverTokenTtlMinutes: integer('HANDOVER_TOKEN_TTL_MINUTES', 10),
  handoverPickupEarlyMinutes: integer('HANDOVER_PICKUP_EARLY_MINUTES', 60),
  // Condition reports may still be added this long after the pickup / return was verified.
  conditionPickupGraceMinutes: integer('CONDITION_PICKUP_GRACE_MINUTES', 30),
  conditionReturnGraceHours: integer('CONDITION_RETURN_GRACE_HOURS', 24),
  // A completed rental can be reviewed for this many days after it was completed.
  reviewWindowDays: integer('REVIEW_WINDOW_DAYS', 90),
  sessionSecret,
  sessionTtlDays: integer('SESSION_TTL_DAYS', 7),
  bcryptRounds: integer('BCRYPT_ROUNDS', 12),
  uploadDir,
  privateUploadDir,
  // Place search (geocoding) through OpenStreetMap Nominatim or a compatible service. The
  // public Nominatim service requires an identifying User-Agent, so place search stays off
  // until GEOCODER_USER_AGENT is set. See README "Maps and place search".
  // Origin of the map tile server used by the built frontend, allowed in the CSP's img-src.
  // Must match VITE_MAP_TILE_URL in the client. Set to an empty value to allow none.
  mapTileOrigin: process.env.MAP_TILE_ORIGIN === undefined ? 'https://tile.openstreetmap.org' : (process.env.MAP_TILE_ORIGIN.trim() || null),
  geocoder: Object.freeze({
    url: process.env.GEOCODER_URL?.trim() || 'https://nominatim.openstreetmap.org/search',
    userAgent: process.env.GEOCODER_USER_AGENT?.trim() || null,
  }),
});
