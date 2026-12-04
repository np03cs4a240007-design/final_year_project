// Map and location helpers. No keys or secrets: the tile server is a public URL template,
// configurable with VITE_MAP_TILE_URL / VITE_MAP_ATTRIBUTION (see README "Maps and place search").

export const TILE_URL = import.meta.env?.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION = import.meta.env?.VITE_MAP_ATTRIBUTION
  || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
// The OpenStreetMap tile policy allows zoom levels up to 19.
export const MAX_ZOOM = 19;

// Kathmandu valley, used when no location has been chosen.
export const DEFAULT_CENTER = { latitude: 27.7, longitude: 85.33 };
export const DEFAULT_ZOOM = 11;

// Same box as the server's SERVICE_AREA (Nepal with a small margin).
export const SERVICE_AREA = { minLatitude: 26.3, maxLatitude: 30.5, minLongitude: 80.0, maxLongitude: 88.3 };
export function insideServiceArea(latitude, longitude) {
  return latitude >= SERVICE_AREA.minLatitude && latitude <= SERVICE_AREA.maxLatitude
    && longitude >= SERVICE_AREA.minLongitude && longitude <= SERVICE_AREA.maxLongitude;
}

export const RADIUS_OPTIONS = [2, 5, 10, 25, 50, 100];
export const DEFAULT_RADIUS_KM = 10;

// Manual fallback when location permission is refused or place search is unavailable:
// the centres of Nepal's larger cities (public reference points, not listing data).
export const NEPAL_PLACES = [
  { label: 'Kathmandu', latitude: 27.7172, longitude: 85.3240 },
  { label: 'Lalitpur (Patan)', latitude: 27.6644, longitude: 85.3188 },
  { label: 'Bhaktapur', latitude: 27.6710, longitude: 85.4298 },
  { label: 'Kirtipur', latitude: 27.6787, longitude: 85.2775 },
  { label: 'Pokhara', latitude: 28.2096, longitude: 83.9856 },
  { label: 'Bharatpur (Chitwan)', latitude: 27.6766, longitude: 84.4304 },
  { label: 'Hetauda', latitude: 27.4287, longitude: 85.0322 },
  { label: 'Butwal', latitude: 27.7006, longitude: 83.4484 },
  { label: 'Biratnagar', latitude: 26.4525, longitude: 87.2718 },
  { label: 'Dharan', latitude: 26.8065, longitude: 87.2846 },
  { label: 'Birgunj', latitude: 27.0104, longitude: 84.8778 },
  { label: 'Janakpur', latitude: 26.7288, longitude: 85.9263 },
  { label: 'Nepalgunj', latitude: 28.0500, longitude: 81.6167 },
  { label: 'Dhangadhi', latitude: 28.6852, longitude: 80.6216 },
];

// "0.4 km", "3.1 km", "24 km": always approximate, because distances are measured to the
// listing's approximate pickup area, not the exact point.
export function formatDistance(km) {
  if (km === null || km === undefined || !Number.isFinite(Number(km))) return null;
  const value = Number(km);
  if (value < 1) return 'under 1 km';
  return `about ${value < 10 ? value.toFixed(1) : Math.round(value)} km`;
}

// What to tell someone when the browser could not give a location.
// code: GeolocationPositionError codes (1 denied, 2 unavailable, 3 timeout), or 'unsupported'.
export function geolocationErrorMessage(code) {
  switch (code) {
    case 1: return 'Location permission was not given, so your position is not used. Search for a place, pick a city, or click the map instead.';
    case 2: return 'Your device could not work out where you are. Search for a place, pick a city, or click the map instead.';
    case 3: return 'Finding your location took too long. Try again, or search for a place instead.';
    case 'insecure': return 'Your browser only shares location on a secure (https) page. Search for a place or pick a city instead.';
    default: return 'This browser cannot share its location. Search for a place or pick a city instead.';
  }
}

// About 100 m: enough for a "near me" search, without sending a precise position.
export const roundForSearch = (value) => Math.round(Number(value) * 1000) / 1000;

// Listings in the same approximate cell share one public point, so they become one marker.
export function groupByPoint(items) {
  const groups = new Map();
  for (const item of items) {
    if (!item.approxLocation) continue;
    const key = `${item.approxLocation.latitude},${item.approxLocation.longitude}`;
    if (!groups.has(key)) groups.set(key, { key, point: item.approxLocation, items: [] });
    groups.get(key).items.push(item);
  }
  return [...groups.values()];
}

// A link to view an exact point on openstreetmap.org (used for confirmed bookings only).
export function osmLink({ latitude, longitude }, zoom = 18) {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=${zoom}/${latitude}/${longitude}`;
}
