// Renter workspace: requests, upcoming and past rentals.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listMyBookings } from '../../api/bookings.js';
import BookingRow from '../../components/booking/BookingRow.jsx';
import PageTitle from '../../components/ui/PageTitle.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { BOOKING_GROUPS } from '../../utils/booking.js';

function sortForGroup(key, items) {
  // Upcoming and open items soonest first; history most recent first.
  const ascending = ['requests', 'upcoming', 'active'].includes(key);
  return [...items].sort((a, b) => (ascending ? 1 : -1) * (new Date(a.startAt) - new Date(b.startAt)));
}

export default function MyRentalsPage() {
  const { status, data, error, reload } = useAsync((signal) => listMyBookings({ signal }), []);
  const [selected, setSelected] = useState(null);

  const items = data?.items ?? [];
  const groups = BOOKING_GROUPS.map((group) => ({ ...group, items: items.filter((item) => group.statuses.includes(item.status)) }));
  const active = selected ?? groups.find((group) => group.items.length > 0)?.key ?? 'requests';
  const current = groups.find((group) => group.key === active);

  return (
    <div className="max-w-4xl">
      <PageTitle title="My bookings" description="Your booking requests and rentals. Times are in Nepal time." />

      <div role="group" aria-label="Filter bookings by status" className="-mx-4 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
        <div className="flex min-w-max gap-1">
          {groups.map((group) => (
            <button key={group.key} type="button" aria-pressed={active === group.key} onClick={() => setSelected(group.key)}
              className={`-mb-px flex h-11 items-center gap-1.5 border-b-2 px-2 text-sm ${active === group.key ? 'border-forest font-medium text-forest' : 'border-transparent text-sage hover:text-ink'}`}>
              {group.label}
              <span className="rounded-full bg-surface-raised px-1.5 text-xs tabular-nums text-ink">{data ? group.items.length : '–'}</span>
            </button>
          ))}
        </div>
      </div>

      {status === 'loading' && !data && <p role="status" className="py-6 text-sage">Loading your rentals…</p>}
      {status === 'error' && (
        <div role="alert" className="py-6">
          <p className="font-medium text-danger">Your rentals could not be loaded.</p>
          <p className="mt-1 text-sm text-sage">{error.message}</p>
          <button type="button" onClick={reload} className="mt-2 text-sm font-medium text-forest underline underline-offset-4">Try again</button>
        </div>
      )}

      {data && items.length === 0 && (
        <div className="py-10">
          <p className="font-medium">You haven’t requested any equipment yet.</p>
          <p className="mt-1 text-sm text-sage">Find something to rent, check your dates and send a request to the owner.</p>
          <Link to="/explore" className="mt-3 inline-block text-sm font-medium text-forest underline underline-offset-4">Explore equipment</Link>
        </div>
      )}

      {data && items.length > 0 && current.items.length === 0 && (
        <p className="py-6 text-sm text-sage">Nothing here.</p>
      )}

      {current && current.items.length > 0 && (
        <ul className="divide-y divide-line">
          {sortForGroup(current.key, current.items).map((booking) => (
            <BookingRow key={booking.id} booking={booking} counterpart={`Owner: ${booking.owner.fullName}`} />
          ))}
        </ul>
      )}
    </div>
  );
}
