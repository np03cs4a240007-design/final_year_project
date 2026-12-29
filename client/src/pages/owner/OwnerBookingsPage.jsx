// Owner workspace for bookings: requests awaiting a decision come first, with the
// actions inline; then upcoming pickups, rentals in progress and history.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listOwnerBookings } from '../../api/bookings.js';
import FormMessage from '../../components/FormMessage.jsx';
import BookingActions from '../../components/booking/BookingActions.jsx';
import BookingRow from '../../components/booking/BookingRow.jsx';
import { useAsync } from '../../hooks/useAsync.js';

const byStart = (direction) => (a, b) => direction * (new Date(a.startAt) - new Date(b.startAt));

function Section({ title, description, items, empty, renderAside }) {
  return (
    <section className="mt-8" aria-label={title}>
      <h2 className="font-semibold">{title} <span className="font-normal text-sage tabular-nums">({items.length})</span></h2>
      {description && <p className="text-sm text-sage">{description}</p>}
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-sage">{empty}</p>
      ) : (
        <ul className="mt-1 divide-y divide-line border-y border-line">
          {items.map((booking) => (
            <BookingRow key={booking.id} booking={booking} counterpart={`Renter: ${booking.renter.fullName}`} aside={renderAside?.(booking)} />
          ))}
        </ul>
      )}
    </section>
  );
}

export default function OwnerBookingsPage() {
  const { status, data, error, reload } = useAsync((signal) => listOwnerBookings({ signal }), []);
  const [message, setMessage] = useState(null);
  const [showHistory, setShowHistory] = useState(false);

  const items = data?.items ?? [];
  const pending = items.filter((b) => b.status === 'pending').sort(byStart(1));
  const upcoming = items.filter((b) => b.status === 'approved').sort(byStart(1));
  const inUse = items.filter((b) => b.status === 'active').sort(byStart(1));
  const history = items.filter((b) => !['pending', 'approved', 'active'].includes(b.status)).sort(byStart(-1));

  function handleChanged(updated, action) {
    if (updated) {
      setMessage({
        tone: 'success',
        text: action === 'approve'
          ? `${updated.reference} approved. The renter can now see your contact details.`
          : action === 'reject' ? `${updated.reference} declined.` : `${updated.reference} cancelled.`,
      });
    }
    reload();
  }

  return (
    <div className="max-w-4xl">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Bookings and rentals</h1>
      <p className="mt-1 text-sm text-sage">Requests waiting for your decision, upcoming pickups, rentals in progress and history. Times are in Nepal time.</p>
      <div className="mt-4"><FormMessage tone={message?.tone}>{message?.text}</FormMessage></div>

      {status === 'loading' && !data && <p role="status" className="py-6 text-sage">Loading bookings…</p>}
      {status === 'error' && (
        <div role="alert" className="py-6">
          <p className="font-medium text-danger">Bookings could not be loaded.</p>
          <p className="mt-1 text-sm text-sage">{error.message}</p>
          <button type="button" onClick={reload} className="mt-2 text-sm font-medium text-forest underline underline-offset-4">Try again</button>
        </div>
      )}

      {data && items.length === 0 && (
        <div className="py-10">
          <p className="font-medium">No booking requests yet.</p>
          <p className="mt-1 text-sm text-sage">Requests appear here once renters find your active listings.</p>
          <Link to="/owner/listings" className="mt-3 inline-block text-sm font-medium text-forest underline underline-offset-4">Manage your listings</Link>
        </div>
      )}

      {data && items.length > 0 && (
        <>
          <Section
            title="Needs your decision"
            description="Each request holds its dates until you decide or it expires."
            items={pending}
            empty="No requests are waiting for you."
            renderAside={(booking) => <BookingActions booking={booking} onChanged={handleChanged} compact />}
          />
          <Section title="Upcoming pickups" items={upcoming} empty="No confirmed bookings coming up." />
          <Section title="In use" items={inUse} empty="Nothing is out on rent right now." />

          <section className="mt-8">
            <button type="button" onClick={() => setShowHistory((open) => !open)} aria-expanded={showHistory}
              className="text-sm font-medium text-forest underline underline-offset-4">
              {showHistory ? 'Hide' : 'Show'} past and closed bookings ({history.length})
            </button>
            {showHistory && history.length > 0 && (
              <ul className="mt-2 divide-y divide-line border-y border-line">
                {history.map((booking) => <BookingRow key={booking.id} booking={booking} counterpart={`Renter: ${booking.renter.fullName}`} />)}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
