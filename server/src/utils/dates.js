// Calendar-date helpers. Rental dates are plain 'YYYY-MM-DD' calendar dates in Nepal.

export const BUSINESS_TIME_ZONE = 'Asia/Kathmandu';

// Today's date in Nepal as 'YYYY-MM-DD' (en-CA formats dates in ISO order).
export function todayInNepal(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Nepal has a fixed offset (UTC+05:45, no daylight saving), so conversions are exact.
export const NEPAL_OFFSET_MINUTES = 345;
const DAY_MS = 86_400_000;
const OFFSET_MS = NEPAL_OFFSET_MINUTES * 60_000;

// The UTC instant at which a Nepal calendar day begins ('2026-11-01' -> 2026-10-31T18:15Z).
export function nepalMidnightUtc(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day) - OFFSET_MS);
}

// The Nepal calendar date ('YYYY-MM-DD') that contains the given instant.
export function nepalDateOf(instant) {
  return new Date(instant.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(dateString, days) {
  return nepalDateOf(new Date(nepalMidnightUtc(dateString).getTime() + days * DAY_MS));
}

const nepalTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: BUSINESS_TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

// For messages shown to people: 2026-11-15T03:15Z -> 'Sun 15 Nov, 09:00 NPT'.
export function formatNepalTime(instant) {
  return `${nepalTimeFormatter.format(instant)} NPT`;
}

// Rental days charged for [start, end): every started 24-hour period counts as one day.
export function chargedDays(start, end) {
  return Math.ceil((end.getTime() - start.getTime()) / DAY_MS);
}

// Inclusive number of days from start to end ('2026-11-01' to '2026-11-03' is 3 days).
export function inclusiveDays(start, end) {
  const toUtc = (value) => {
    const [year, month, day] = value.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((toUtc(end) - toUtc(start)) / 86_400_000) + 1;
}
