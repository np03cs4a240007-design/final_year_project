// Owner workspace overview: what needs attention now, counted from the owner's own listings
// and bookings when the page loads. Nothing here is estimated or sample data.
import { ArrowRight, CalendarRange, CreditCard, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { listOwnerBookings } from '../../api/bookings.js';
import { listMyEquipment } from '../../api/equipment.js';
import BookingRow from '../../components/booking/BookingRow.jsx';
import PageTitle from '../../components/ui/PageTitle.jsx';
import { useAsync } from '../../hooks/useAsync.js';

function Figure({ label, value, to, attention }) {
  return (
    <li>
      <Link to={to} className="block rounded border border-line bg-surface p-4 hover:border-sage">
        <p className={`text-2xl font-semibold tabular-nums ${attention && value > 0 ? 'text-warn' : ''}`}>{value}</p>
        <p className="text-sm text-sage">{label}</p>
      </Link>
    </li>
  );
}

function Section({ title, items, empty, link }) {
  return (
    <section className="rounded border border-line bg-surface p-4" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title} <span className="font-normal text-sage">({items.length})</span></h2>
        <Link to={link} className="inline-flex items-center gap-1 text-sm text-forest hover:underline">View all <ArrowRight aria-hidden="true" size={14} /></Link>
      </div>
      {items.length === 0
        ? <p className="mt-2 text-sm text-sage">{empty}</p>
        : <ul className="divide-y divide-line">{items.slice(0, 4).map((b) => <BookingRow key={b.id} booking={b} counterpart={`Renter: ${b.renter.fullName}`} />)}</ul>}
    </section>
  );
}

export default function OwnerOverviewPage() {
  const equipment = useAsync((signal) => listMyEquipment({ signal }), []);
  const bookings = useAsync((signal) => listOwnerBookings({ signal }), []);
  const error = equipment.error ?? bookings.error;
  const loading = (!equipment.data && !equipment.error) || (!bookings.data && !bookings.error);

  const title = <PageTitle title="Overview" description="Your listings and rentals at a glance. Times are in Nepal time." />;
  if (loading) {
    return (
      <div>
        {title}
        <ul aria-hidden="true" className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((n) => <li key={n} className="h-20 animate-pulse rounded bg-surface-raised" />)}</ul>
        <p role="status" className="sr-only">Loading your overview…</p>
      </div>
    );
  }
  if (error) {
    return (
      <div>
        {title}
        <div role="alert">
          <p className="font-medium text-danger">Your overview could not be loaded.</p>
          <p className="mt-1 text-sm text-sage">{error.message}</p>
          <button type="button" onClick={() => { equipment.reload(); bookings.reload(); }} className="mt-2 text-sm font-medium text-forest underline underline-offset-4">Try again</button>
        </div>
      </div>
    );
  }

  const counts = equipment.data.counts;
  const items = bookings.data.items;
  const byStart = (a, b) => new Date(a.startAt) - new Date(b.startAt);
  const pending = items.filter((b) => b.status === 'pending').sort(byStart);
  const upcoming = items.filter((b) => b.status === 'approved').sort(byStart);
  const active = items.filter((b) => b.status === 'active').sort(byStart);
  const completed = items.filter((b) => ['returned', 'completed'].includes(b.status)).sort((a, b) => byStart(b, a));

  if (counts.total === 0) {
    return (
      <div>
        {title}
        <div className="rounded border border-dashed border-line p-6">
          <p className="font-medium">You have not listed any equipment yet.</p>
          <p className="mt-1 text-sm text-sage">Add a listing with a photo, price and pickup area. It stays a draft until you publish it.</p>
          <Link to="/owner/listings/new" className="mt-4 inline-flex h-10 items-center gap-2 rounded bg-forest px-4 text-sm font-medium text-on-primary hover:bg-forest-dark">
            <Plus aria-hidden="true" size={17} />List your first equipment
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      {title}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Requests waiting for you" value={pending.length} to="/owner/bookings" attention />
        <Figure label="Out on rent now" value={active.length} to="/owner/bookings" />
        <Figure label="Upcoming pickups" value={upcoming.length} to="/owner/bookings" />
        <Figure label={`Active listings (of ${counts.total})`} value={counts.active} to="/owner/listings" />
      </ul>

      <div className="mt-4 flex flex-wrap gap-2 text-sm">
        <Link to="/owner/availability" className="inline-flex h-10 items-center gap-2 rounded border border-line bg-surface px-3 hover:border-sage"><CalendarRange aria-hidden="true" size={16} />Manage availability</Link>
        <Link to="/owner/payments" className="inline-flex h-10 items-center gap-2 rounded border border-line bg-surface px-3 hover:border-sage"><CreditCard aria-hidden="true" size={16} />Payments and deposits</Link>
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Section title="Needs your decision" items={pending} empty="No requests are waiting for you." link="/owner/bookings" />
        <Section title="Active rentals" items={active} empty="Nothing is out on rent right now." link="/owner/bookings" />
        <Section title="Upcoming pickups" items={upcoming} empty="No confirmed bookings coming up." link="/owner/bookings" />
        <Section title="Completed rentals" items={completed} empty="No rentals have been returned yet." link="/owner/bookings" />
      </div>
    </div>
  );
}
