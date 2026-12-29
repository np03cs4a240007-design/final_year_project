// Month calendar (Nepal time) marking days that are fully or partly unavailable.
// It is a read-only overview; the exact check happens on the server for chosen times.
import { useState } from 'react';
import { todayInNepal } from '../../utils/format.js';
import { addDaysToDate, nepalDayStartMs } from '../../utils/booking.js';

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthFormatter = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabelFormatter = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

function dayStatus(date, periods) {
  const start = nepalDayStartMs(date);
  const end = start + DAY_MS;
  let covered = 0;
  for (const period of periods) {
    const from = Math.max(start, new Date(period.startAt).getTime());
    const to = Math.min(end, new Date(period.endAt).getTime());
    if (to > from) covered += to - from;
  }
  if (covered >= DAY_MS) return 'full';
  return covered > 0 ? 'partial' : 'free';
}

function monthDays(year, month) {
  const first = new Date(Date.UTC(year, month, 1));
  const leading = (first.getUTCDay() + 6) % 7; // Monday-first weeks
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = Array.from({ length: leading }, () => null);
  for (let day = 1; day <= count; day += 1) {
    cells.push(`${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return cells;
}

export default function AvailabilityCalendar({ periods, selection }) {
  const today = todayInNepal();
  const [offset, setOffset] = useState(0);
  const [baseYear, baseMonth] = today.split('-').map(Number);
  const shown = new Date(Date.UTC(baseYear, baseMonth - 1 + offset, 1));
  const year = shown.getUTCFullYear();
  const month = shown.getUTCMonth();

  // Days touched by the renter's chosen period, for highlighting.
  const selected = new Set();
  if (selection?.startDate && selection?.endDate && selection.endDate >= selection.startDate) {
    for (let d = selection.startDate; d <= selection.endDate; d = addDaysToDate(d, 1)) selected.add(d);
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => setOffset((o) => o - 1)} disabled={offset === 0}
          className="rounded px-2 py-1 text-sm text-sage hover:text-ink disabled:opacity-30" aria-label="Previous month">‹</button>
        <p className="text-sm font-medium" aria-live="polite">{monthFormatter.format(shown)}</p>
        <button type="button" onClick={() => setOffset((o) => o + 1)} disabled={offset >= 11}
          className="rounded px-2 py-1 text-sm text-sage hover:text-ink disabled:opacity-30" aria-label="Next month">›</button>
      </div>

      <div role="grid" aria-label={`Availability in ${monthFormatter.format(shown)}`} className="mt-1 grid grid-cols-7 gap-px text-center text-xs">
        {WEEKDAYS.map((day) => <div key={day} role="columnheader" className="py-1 text-sage">{day}</div>)}
        {monthDays(year, month).map((date, index) => {
          if (!date) return <div key={`blank-${index}`} role="gridcell" />;
          const past = date < today;
          const status = past ? 'past' : dayStatus(date, periods);
          const isSelected = selected.has(date);
          const label = `${dayLabelFormatter.format(new Date(`${date}T00:00:00Z`))}: ${
            { past: 'in the past', full: 'unavailable', partial: 'partly unavailable', free: 'available' }[status]
          }${isSelected ? ', in your chosen period' : ''}`;
          const styles = {
            past: 'text-line',
            full: 'bg-line text-sage line-through',
            partial: 'bg-warn-bg text-warn',
            free: 'text-ink',
          }[status];
          return (
            <div key={date} role="gridcell" aria-label={label} title={label}
              className={`py-1.5 ${styles} ${isSelected ? 'ring-1 ring-inset ring-forest font-semibold' : ''}`}>
              {Number(date.slice(8))}
            </div>
          );
        })}
      </div>

      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-sage">
        <li className="flex items-center gap-1"><span className="inline-block h-3 w-3 bg-line" aria-hidden="true" /> Unavailable</li>
        <li className="flex items-center gap-1"><span className="inline-block h-3 w-3 bg-warn-bg" aria-hidden="true" /> Partly unavailable</li>
        <li className="flex items-center gap-1"><span className="inline-block h-3 w-3 ring-1 ring-forest" aria-hidden="true" /> Your dates</li>
      </ul>
    </div>
  );
}
