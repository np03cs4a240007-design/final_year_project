// Administrative overview. Every figure is counted from the database when the page loads;
// "Needs attention now" (current state) is kept apart from all-time totals (history).
import { Link } from 'react-router-dom';
import { getDashboard } from '../../api/admin.js';
import { PageHeader, Tag } from '../../components/admin/AdminList.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { REPORT_STATUS_LABELS, ROLE_LABELS } from '../../utils/admin.js';
import { BOOKING_STATUS_LABELS } from '../../utils/booking.js';
import { formatDateTime } from '../../utils/format.js';
import { STATUS_LABELS as LISTING_STATUS_LABELS } from '../../utils/listing.js';

function Figure({ label, value, to, tone = 'ink', hint }) {
  const body = (
    <>
      <p className={`text-2xl font-semibold tabular-nums sm:text-3xl ${tone === 'warn' && value > 0 ? 'text-warn' : 'text-ink'}`}>{value}</p>
      <p className="text-sm">{label}</p>
      {hint && <p className="text-xs text-sage">{hint}</p>}
    </>
  );
  return (
    <li className="border border-line bg-surface p-4">
      {to ? <Link to={to} className="block hover:underline">{body}</Link> : body}
    </li>
  );
}

const ISSUE_LABELS = {
  report: 'Report', deposit_claim: 'Deposit claim', payment_dispute: 'Payment dispute', refund_failed: 'Failed refund', overdue_rental: 'Overdue return',
};

// The oldest unresolved items across reports, deposits, payments and rentals, from the database.
function PendingIssues({ issues }) {
  return (
    <section aria-labelledby="pending-issues" className="mt-8">
      <h2 id="pending-issues" className="font-semibold">
        Pending issues <span className="font-normal text-sage">({issues.total})</span>
      </h2>
      {issues.total === 0 ? (
        <p className="mt-2 border border-dashed border-line p-4 text-sm text-sage">Nothing is waiting for an administrator right now.</p>
      ) : (
        <>
          <ol className="mt-2 divide-y divide-line border-y border-line">
            {issues.items.map((item) => (
              <li key={`${item.type}-${item.id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
                <div className="min-w-0">
                  <Tag tone={item.type === 'report' || item.type === 'overdue_rental' ? 'warn' : 'danger'}>{ISSUE_LABELS[item.type]}</Tag>{' '}
                  <Link to={item.link} className="font-medium hover:underline">{item.title}</Link>
                  <p className="text-xs text-sage">{item.detail}</p>
                </div>
                <span className="whitespace-nowrap text-xs text-sage">since {formatDateTime(item.since)}</span>
              </li>
            ))}
          </ol>
          {issues.total > issues.items.length && (
            <p className="mt-2 text-xs text-sage">Showing the oldest {issues.items.length} of {issues.total}. See <Link to="/admin/reports?status=active" className="underline">reports</Link> and <Link to="/admin/disputes" className="underline">disputes and refunds</Link>.</p>
          )}
        </>
      )}
    </section>
  );
}

function Breakdown({ title, counts, labels, linkFor }) {
  const entries = Object.entries(labels).map(([key, label]) => [key, label, counts[key] ?? 0]);
  return (
    <section className="border border-line bg-surface p-4" aria-label={title}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <dl className="mt-2 divide-y divide-line text-sm">
        {entries.map(([key, label, n]) => (
          <div key={key} className="flex justify-between py-1.5">
            <dt>{linkFor ? <Link to={linkFor(key)} className="hover:underline">{label}</Link> : label}</dt>
            <dd className="tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function AdminDashboardPage() {
  const { status, data, error, reload } = useAsync((signal) => getDashboard({ signal }), []);

  if (status === 'loading' && !data) return <p role="status" className="text-sage">Loading dashboard…</p>;
  if (error && !data) {
    return (
      <div role="alert">
        <p className="text-danger">The dashboard could not be loaded. {error.message}</p>
        <button type="button" onClick={reload} className="mt-2 text-sm font-medium text-forest underline underline-offset-4">Try again</button>
      </div>
    );
  }

  const usersByRole = Object.fromEntries(Object.entries(data.users.byRole).map(([role, c]) => [role, c.active + c.suspended]));
  return (
    <div>
      <PageHeader title="Dashboard">
        Counted from the database at {formatDateTime(data.generatedAt)}.{' '}
        <button type="button" onClick={reload} className="font-medium text-forest underline underline-offset-4">Refresh</button>
      </PageHeader>

      <h2 className="mt-6 font-semibold">Needs attention now</h2>
      <ul className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Reports open or under review" value={data.reports.needingAttention} tone="warn" to="/admin/reports?status=active" />
        <Figure label="Items out on rental" value={data.rentals.active} to="/admin/bookings?status=active"
          hint={data.rentals.overdue ? `${data.rentals.overdue} past the agreed return time` : 'None overdue'} />
        <Figure label="Disputed payment outcomes" value={data.payments.disputed} tone="warn" to="/admin/disputes?issue=disputed" />
        <Figure label="Booking requests awaiting owners" value={data.bookings.byStatus.pending ?? 0} to="/admin/bookings?status=pending" />
      </ul>

      <PendingIssues issues={data.pendingIssues} />

      <h2 className="mt-8 font-semibold">All records</h2>
      <ul className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Registered users" value={data.users.total} to="/admin/users" hint={`${data.users.suspended} suspended`} />
        <Figure label="Active listings" value={data.listings.byStatus.active ?? 0} to="/admin/listings?status=active" />
        <Figure label="Deposits currently held" value={data.payments.depositsHeld} to="/admin/payments?component=security_deposit&status=held" />
        <Figure label="Reviews" value={data.reviews.total} to="/admin/reviews" hint={`${data.reviews.hidden} hidden by moderators`} />
      </ul>

      <div className="mt-6 grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <Breakdown title="Users by role" counts={usersByRole} labels={ROLE_LABELS} linkFor={(role) => `/admin/users?role=${role}`} />
        <Breakdown title="Listings by status" counts={data.listings.byStatus} labels={LISTING_STATUS_LABELS} linkFor={(s) => `/admin/listings?status=${s}`} />
        <Breakdown title="Bookings by status" counts={data.bookings.byStatus} labels={BOOKING_STATUS_LABELS} linkFor={(s) => `/admin/bookings?status=${s}`} />
        <Breakdown title="Reports by status" counts={data.reports.byStatus} labels={REPORT_STATUS_LABELS} linkFor={(s) => `/admin/reports?status=${s}`} />
      </div>
    </div>
  );
}
