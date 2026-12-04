// Consistent display formatting for money and time across the app.
// The API sends money as decimal strings and timestamps as UTC ISO strings;
// everything is shown in Nepal time and Nepalese rupees.

export const DISPLAY_TIME_ZONE = 'Asia/Kathmandu';

const rupeeFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

// formatNPR('1500.00') -> 'Rs. 1,500'; formatNPR('150000') -> 'Rs. 1,50,000'
export function formatNPR(amount) {
  const value = Number(amount);
  if (amount === null || amount === undefined || !Number.isFinite(value)) return '—';
  return `Rs. ${rupeeFormatter.format(value)}`;
}

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: DISPLAY_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

// formatDateTime('2026-10-26T08:15:00.000Z') -> '26 Oct 2026, 14:00:00 NPT'
export function formatDateTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return `${dateTimeFormatter.format(date)} NPT`;
}

const instantDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: DISPLAY_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

// Date part of a UTC timestamp, in Nepal time. formatInstantDate('2026-10-26T20:00:00Z') -> '27 Oct 2026'
export function formatInstantDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return instantDateFormatter.format(date);
}

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

// Today's calendar date in Nepal as 'YYYY-MM-DD' (for date inputs' min value).
export function todayInNepal() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: DISPLAY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

// formatDateRange('2026-11-03', '2026-11-05') -> '3 Nov 2026 – 5 Nov 2026'
export function formatDateRange(start, end) {
  return start === end ? formatDate(start) : `${formatDate(start)} – ${formatDate(end)}`;
}

// For calendar dates from DATE columns ('YYYY-MM-DD'), which have no time zone.
// formatDate('2026-11-03') -> '3 Nov 2026'
export function formatDate(dateString) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString ?? '');
  if (!match) return '—';
  const [, year, month, day] = match.map(Number);
  return dateFormatter.format(new Date(Date.UTC(year, month - 1, day)));
}
