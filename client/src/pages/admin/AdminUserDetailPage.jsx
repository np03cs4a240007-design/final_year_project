// One account for administrators: details, what it owns and rents (current separate from
// history), reports, the audit trail, and suspension or reactivation with a reason.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getAdminUser, setUserStatus } from '../../api/admin.js';
import FormMessage from '../../components/FormMessage.jsx';
import { Tag } from '../../components/admin/AdminList.jsx';
import ReasonDialog from '../../components/admin/ReasonDialog.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import {
  REPORT_CATEGORY_LABELS, REPORT_STATUS_LABELS, REPORT_TARGET_LABELS, ROLE_LABELS, auditActionLabel,
} from '../../utils/admin.js';
import { BOOKING_STATUS_LABELS, formatWhen } from '../../utils/booking.js';
import { formatDateTime, formatInstantDate } from '../../utils/format.js';
import { STATUS_LABELS as LISTING_STATUS_LABELS } from '../../utils/listing.js';

function Section({ title, children, count }) {
  return (
    <section className="mt-8">
      <h2 className="font-semibold">{title}{count !== undefined && <span className="font-normal text-sage"> ({count})</span>}</h2>
      {children}
    </section>
  );
}

function BookingList({ bookings, empty }) {
  if (bookings.length === 0) return <p className="mt-2 text-sm text-sage">{empty}</p>;
  return (
    <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
      {bookings.map((b) => (
        <li key={b.id} className="flex flex-wrap justify-between gap-2 py-2">
          <span>
            <Link to={`/bookings/${b.id}`} className="font-mono underline">{b.reference}</Link> · {b.equipment.title}
            <span className="block text-xs text-sage">As {b.userIs} · {formatWhen(b.startAt)} → {formatWhen(b.endAt)}</span>
          </span>
          <Tag tone={b.isCurrent ? 'ok' : 'muted'}>{BOOKING_STATUS_LABELS[b.status]}</Tag>
        </li>
      ))}
    </ul>
  );
}

export default function AdminUserDetailPage() {
  const { id } = useParams();
  const { status, data: user, error, setData } = useAsync((signal) => getAdminUser(id, { signal }), [id]);
  const [dialog, setDialog] = useState(null); // 'suspend' | 'reactivate'
  const [message, setMessage] = useState(null);

  if (status === 'loading' && !user) return <p role="status" className="text-sage">Loading account…</p>;
  if (error && !user) {
    return (
      <div role="alert">
        <p className="text-danger">{error.status === 404 ? 'This user does not exist.' : error.message}</p>
        <Link to="/admin/users" className="mt-2 inline-block text-sm underline">Back to users</Link>
      </div>
    );
  }

  async function changeStatus(reason) {
    const updated = await setUserStatus(user.id, dialog, reason);
    setData(updated);
    setMessage({ tone: 'success', text: dialog === 'suspend' ? 'Account suspended and signed out everywhere. Recorded in the audit log.' : 'Account reactivated. Recorded in the audit log.' });
    setDialog(null);
  }

  const openBookings = user.bookings.current.length;
  return (
    <div>
      <Link to="/admin/users" className="text-sm text-sage hover:text-ink">← Users</Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{user.profile.fullName}</h1>
          <p className="text-sm text-sage">{user.email} · {ROLE_LABELS[user.role]}</p>
          <p className="mt-1 flex flex-wrap gap-1">
            <Tag tone={user.accountStatus === 'suspended' ? 'danger' : 'ok'}>{user.accountStatus}</Tag>
            {user.isDemoData && <Tag>Demo data</Tag>}
          </p>
        </div>
        <div className="text-right">
          {user.canSuspend && (
            <button type="button" onClick={() => setDialog('suspend')} className="rounded border border-line px-4 py-2 text-sm font-medium text-danger hover:border-danger">Suspend account</button>
          )}
          {user.canReactivate && (
            <button type="button" onClick={() => setDialog('reactivate')} className="rounded bg-forest px-4 py-2 text-sm font-medium text-on-primary hover:bg-forest-dark">Reactivate account</button>
          )}
          {user.suspendBlocker && <p className="mt-1 max-w-xs text-xs text-sage">{user.suspendBlocker.message}</p>}
        </div>
      </div>
      <div className="mt-3"><FormMessage tone={message?.tone}>{message?.text}</FormMessage></div>

      <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div><dt className="inline text-sage">Joined </dt><dd className="inline">{formatInstantDate(user.createdAt)}</dd></div>
        <div><dt className="inline text-sage">Last login </dt><dd className="inline">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Never'}</dd></div>
        <div><dt className="inline text-sage">Signed-in sessions </dt><dd className="inline">{user.activeSessions}</dd></div>
        <div><dt className="inline text-sage">City </dt><dd className="inline">{user.profile.city ?? '—'}</dd></div>
        <div><dt className="inline text-sage">Phone </dt><dd className="inline">{user.profile.phone ?? '—'}</dd></div>
      </dl>

      {user.role === 'owner' && (
        <Section title="Listings" count={user.listings.length}>
          {user.listings.length === 0 ? <p className="mt-2 text-sm text-sage">No listings.</p> : (
            <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
              {user.listings.map((l) => (
                <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span><Link to={`/equipment/${l.id}`} className="underline">{l.title}</Link>{l.openBookings > 0 && <span className="text-xs text-sage"> · {l.openBookings} open booking{l.openBookings === 1 ? '' : 's'}</span>}</span>
                  <Tag tone={l.status === 'suspended' ? 'danger' : l.status === 'active' ? 'ok' : 'muted'}>{LISTING_STATUS_LABELS[l.status]}</Tag>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <Section title="Current bookings" count={openBookings}>
        <p className="text-xs text-sage">Pending, confirmed or out on rental now.</p>
        <BookingList bookings={user.bookings.current} empty="None right now." />
      </Section>
      <Section title="Rental history" count={user.bookings.history.length}>
        <p className="text-xs text-sage">Finished, cancelled, declined and expired bookings. Kept permanently, also while an account is suspended.</p>
        <BookingList bookings={user.bookings.history} empty="No past bookings." />
      </Section>

      <Section title="Reports">
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          {[['about', 'About this user'], ['filed', 'Filed by this user']].map(([key, title]) => (
            <div key={key}>
              <h3 className="text-sm font-medium">{title} ({user.reports[key].length})</h3>
              {user.reports[key].length === 0 ? <p className="text-sm text-sage">None.</p> : (
                <ul className="mt-1 space-y-1 text-sm">
                  {user.reports[key].map((r) => (
                    <li key={r.id}>
                      <Link to={`/admin/reports/${r.id}`} className="underline">#{r.id} {REPORT_CATEGORY_LABELS[r.category]}</Link>
                      <span className="text-xs text-sage"> · {REPORT_TARGET_LABELS[r.targetType]} · {REPORT_STATUS_LABELS[r.status]} · {formatInstantDate(r.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Administrative actions on this account" count={user.audit.length}>
        {user.audit.length === 0 ? <p className="mt-2 text-sm text-sage">None recorded.</p> : (
          <ol className="mt-2 space-y-2 border-l border-line pl-4 text-sm">
            {user.audit.map((entry) => (
              <li key={entry.id}>
                <p><span className="font-medium">{auditActionLabel(entry.action)}</span> <span className="text-sage">by {entry.admin.fullName} · {formatDateTime(entry.at)}</span></p>
                {entry.reason && <p className="text-sage">“{entry.reason}”</p>}
              </li>
            ))}
          </ol>
        )}
      </Section>

      <ReasonDialog
        open={Boolean(dialog)}
        title={dialog === 'suspend' ? `Suspend ${user.profile.fullName}?` : `Reactivate ${user.profile.fullName}?`}
        confirmLabel={dialog === 'suspend' ? 'Suspend account' : 'Reactivate account'}
        tone={dialog === 'suspend' ? 'danger' : 'primary'}
        onConfirm={changeStatus}
        onClose={() => setDialog(null)}
      >
        {dialog === 'suspend' ? (
          <>
            <p>They will be signed out on every device and cannot log in. {user.role === 'owner' && 'Their listings disappear from the marketplace. '}
              Nothing is deleted: bookings, payment records, condition reports and reviews are kept.</p>
            {openBookings > 0 && (
              <p className="mt-2 border-l-4 border-warn bg-warn-bg px-2 py-1 text-warn">
                {openBookings} booking{openBookings === 1 ? ' is' : 's are'} still open. They are not cancelled automatically; review each one from its booking page.
              </p>
            )}
          </>
        ) : <p>They will be able to log in again, and their active listings will be visible again.</p>}
      </ReasonDialog>
    </div>
  );
}
