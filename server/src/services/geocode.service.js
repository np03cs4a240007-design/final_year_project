// Place search: turns a typed place name into map points, through OpenStreetMap Nominatim
// (or a compatible service set by GEOCODER_URL). It runs on the server so that:
// - the provider's usage policy can be enforced in one place: an identifying User-Agent, at
//   most one request per second for the whole server, cached answers, and no autocomplete
//   (the browser only searches when the person submits);
// - no provider settings or keys are needed in the frontend.
// Only the search text is sent. Nothing is stored apart from an in-memory cache of answers.
// When the provider fails, the error says so; a search is never answered with made-up places.
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { insideServiceArea } from '../validation/equipment.schemas.js';

const MIN_INTERVAL_MS = 1100;
const TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const MAX_WAITING = 5;
const RESULT_LIMIT = 5;

export const GEOCODER_ATTRIBUTION = 'Place search by OpenStreetMap Nominatim. Data © OpenStreetMap contributors (ODbL).';

const cache = new Map(); // normalised text -> { expiresAt, results }
let lastRequestAt = 0;
let queue = Promise.resolve();
let waiting = 0;

// Tests replace the network call and settings; never used by the application itself.
const overrides = { fetch: null, userAgent: undefined, url: undefined, minIntervalMs: undefined };
export function configureGeocoderForTests(next) {
  Object.assign(overrides, next);
  cache.clear();
  lastRequestAt = 0;
}

const unavailable = () => new AppError(503, 'GEOCODING_UNAVAILABLE',
  'Place search is not set up on this server. Choose a city from the list or click the map to set your location.');
const failed = () => new AppError(502, 'GEOCODING_FAILED',
  'Place search is not responding right now. Try again in a minute, choose a city from the list, or click the map.');

function remember(key, results) {
  if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value); // oldest first
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, results });
}

// Waits for this server's turn so requests are at least MIN_INTERVAL_MS apart.
function inTurn(task) {
  if (waiting >= MAX_WAITING) {
    return Promise.reject(new AppError(503, 'GEOCODING_BUSY', 'Place search is busy. Try again in a few seconds.'));
  }
  waiting += 1;
  const run = queue.then(async () => {
    const interval = overrides.minIntervalMs ?? MIN_INTERVAL_MS;
    const wait = lastRequestAt + interval - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    return task();
  }).finally(() => { waiting -= 1; });
  queue = run.catch(() => {});
  return run;
}

function toResult(place) {
  const latitude = Number(place.lat);
  const longitude = Number(place.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !insideServiceArea(latitude, longitude)) return null;
  return {
    label: String(place.display_name ?? '').slice(0, 300),
    latitude: Math.round(latitude * 1e6) / 1e6,
    longitude: Math.round(longitude * 1e6) / 1e6,
    kind: place.addresstype ?? place.type ?? null,
  };
}

// GET /places/search?q=  ->  { results: [{ label, latitude, longitude, kind }], cached, attribution }
export async function searchPlaces(text) {
  const userAgent = overrides.userAgent !== undefined ? overrides.userAgent : env.geocoder.userAgent;
  if (!userAgent) throw unavailable();

  const key = text.toLowerCase();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return { results: hit.results, cached: true, attribution: GEOCODER_ATTRIBUTION };

  const url = new URL(overrides.url ?? env.geocoder.url);
  url.search = new URLSearchParams({ q: text, format: 'jsonv2', limit: String(RESULT_LIMIT), countrycodes: 'np', 'accept-language': 'en' }).toString();
  const doFetch = overrides.fetch ?? fetch;

  let places;
  try {
    const response = await inTurn(() => doFetch(url, {
      headers: { 'User-Agent': userAgent, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }));
    if (!response.ok) throw failed();
    places = await response.json();
    if (!Array.isArray(places)) throw failed();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw failed(); // network error, timeout or unreadable answer
  }

  const results = places.map(toResult).filter(Boolean);
  remember(key, results);
  return { results, cached: false, attribution: GEOCODER_ATTRIBUTION };
}
