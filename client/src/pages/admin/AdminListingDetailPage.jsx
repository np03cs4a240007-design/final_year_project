// Administrators: one listing. Details, photos, owner, current and past bookings, reports and
// every moderation decision, with the decisions allowed now. Listings are never deleted:
// "reject" removes it from the marketplace and keeps all booking and condition history.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getAdminListing, moderateListing } from '../../api/admin.js';
import EquipmentImage from '../../components/EquipmentImage.jsx';
import FormMessage from '../../components/FormMessage.jsx';
import { PageHeader, Tag } from '../../components/admin/AdminList.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import ReasonDialog from '../../components/admin/ReasonDialog.jsx';
import { RatingSummary } from '../../components/review/Stars.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { REPORT_CATEGORY_LABELS, REPORT_STATUS_LABELS, auditActionLabel } from '../../utils/admin.js';
import { BOOKING_STATUS_LABELS, formatWhen } from '../../utils/booking.js';
import { formatDateTime, formatNPR } from '../../utils/format.js';
import { CONDITION_LABELS, STATUS_LABELS, formatLocation, formatRate } from '../../utils/listing.js';
import { LISTING_STATUS_TONE } from './AdminListingsPage.jsx';

const DECISIONS = {
  approve: {
    button: 'Approve', title: 'Approve this listing?', confirm: 'Approve', tone: 'primary',
    text: 'Records that you reviewed this listing and it may stay as it is. Its status does not change.',
  },
  reject: {
    button: 'Reject and remove', title: 'Remove this listing from the marketplace?', confirm: 'Reject and remove', tone: 'danger',
    text: 'It is hidden from the marketplace and cannot be booked or republished by the owner. Nothing is deleted: its bookings, payment records and condition reports remain. Open bookings are not cancelled automatically.',
  },
  restore: {
    button: 'Restore', title: 'Restore this listing?', confirm: 'Restore', tone: 'primary',
    text: 'The listing becomes inactive. The owner decides when to publish it again.',
  },
};

const BOOKING_COLUMNS = [
  { key: 'ref', header: 'Booking', primary: true, render: (b) => <Link to={`/bookings/${b.id}`} className="whitespace-nowrap font-mono underline">{b.reference}</Link> },
  { key: 'renter', header: 'Renter', render: (b) => <Link to={`/admin/users/${b.renter.id}`} className="underline">{b.renter.fullName}</Link> },
  { key: 'dates', header: 'Dates', render: (b) => `${formatWhen(b.startAt)} → ${formatWhen(b.endAt)}` },
  { key: 'status', header: 'Status', render: (b) => <Tag tone={b.isCurrent ? 'ok' : 'muted'}>{BOOKING_STATUS_LABELS[b.status]}</Tag> },
];

export default function AdminListingDetailPage() {
  const { id } = useParams();
  const { status, data: listing, error, reload, setData } = useAsync((signal) => getAdminListing(id, { signal }), [id]);
  const [dialog, setDialog] = useState(null);
  const [message, setMessage] = useState(null);

  if (status === 'loading' && !listing) return <p role="status" className="text-sage">Loading listing…</p>;
  if (error && !listing) {
    return (
      <div role="alert">
        <p className="text-danger">{error.status === 404 ? 'This listing does not exist.' : `The listing could not be loaded. ${error.message}`}</p>
        {error.status !== 404 && <button type="button" onClick={reload} className="mt-2 text-sm font-medium text-forest underline underline-offset-4">Try again</button>}
        <Link to="/admin/listings" className="mt-2 block text-sm underline">Back to listings</Link>
      </div>
    );
  }

  async function decide(reason) {
    const updated = await moderateListing(listing.id, dialog, reason);
    setData(updated);
    setMessage({ tone: 'success', text: `${DECISIONS[dialog].button}: recorded in the audit log.` });
    setDialog(null);
  }

  const openBookings = listing.bookings.current.length;
  return (
    <div>
      <Link to="/admin/listings" className="text-sm text-sage hover:text-ink">← Listings</Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <PageHeader title={listing.title}>
          {listing.category} · {formatLocation(listing.location)} · {formatRate(listing.rentalRate)} · deposit {formatNPR(listing.depositAmount)}
        </PageHeader>
        <div className="flex flex-wrap gap-2">
          {listing.allowedDecisions.map((decision) => (
            <button key={decision} type="button" onClick={() => setDialog(decision)}
              className={decision === 'reject'
                ? 'rounded border border-line px-3 py-1.5 text-sm font-medium text-danger hover:border-danger'
                : 'rounded border border-forest px-3 py-1.5 text-sm font-medium text-forest hover:bg-forest-tint'}>
              {DECISIONS[decision].button}
            </button>
          ))}
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Tag tone={LISTING_STATUS_TONE[listing.status]}>{STATUS_LABELS[listing.status]}</Tag>
        {listing.isDemoData && <Tag>Demo data</Tag>}
        <span className="text-sage">{CONDITION_LABELS[listing.condition]} condition · listed {formatDateTime(listing.createdAt)}</span>
        <Link to={`/equipment/${listing.id}`} className="underline">Public page</Link>
      </p>
      <div className="mt-3"><FormMessage tone={message?.tone}>{message?.text}</FormMessage></div>

      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="min-w-0 space-y-6">
          <section>
            <h2 className="font-semibold">Description</h2>
            <p className="mt-1 whitespace-pre-line text-sm">{listing.description}</p>
            {listing.images.length > 0 ? (
              <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Photos">
                {listing.images.map((image, index) => <li key={image.id}><EquipmentImage src={image.url} alt={`Photo ${index + 1}`} /></li>)}
              </ul>
            ) : <p className="mt-2 text-sm text-sage">No photos.</p>}
          </section>

          <section>
            <h2 className="font-semibold">Current bookings <span className="font-normal text-sage">({openBookings})</span></h2>
            {openBookings === 0 ? <p className="mt-1 text-sm text-sage">None right now.</p>
              : <DataTable caption="Current bookings" columns={BOOKING_COLUMNS} rows={listing.bookings.current} />}
          </section>
          <section>
            <h2 className="font-semibold">Rental history <span className="font-normal text-sage">({listing.bookings.history.length})</span></h2>
            <p className="text-xs text-sage">Finished, cancelled, declined and expired bookings. Kept whatever happens to the listing.</p>
            {listing.bookings.history.length === 0 ? <p className="mt-1 text-sm text-sage">No past bookings.</p>
              : <DataTable caption="Rental history" columns={BOOKING_COLUMNS} rows={listing.bookings.history} />}
          </section>
        </div>

        <aside className="space-y-6 text-sm">
          <section>
            <h2 className="font-semibold">Owner</h2>
            <p className="mt-1"><Link to={`/admin/users/${listing.owner.id}`} className="underline">{listing.owner.fullName}</Link></p>
            <p className="break-all text-sage">{listing.owner.email}</p>
            <p className="mt-1"><Tag tone={listing.owner.accountStatus === 'suspended' ? 'danger' : 'ok'}>{listing.owner.accountStatus}</Tag></p>
            <p className="mt-2"><RatingSummary rating={listing.rating} emptyText="No equipment reviews yet" /></p>
          </section>
          <section>
            <h2 className="font-semibold">Reports about this listing <span className="font-normal text-sage">({listing.reports.length})</span></h2>
            {listing.reports.length === 0 ? <p className="mt-1 text-sage">None.</p> : (
              <ul className="mt-1 space-y-1">
                {listing.reports.map((r) => (
                  <li key={r.id}>
                    <Link to={`/admin/reports/${r.id}`} className="underline">#{r.id} {REPORT_CATEGORY_LABELS[r.category]}</Link>
                    <span className="text-xs text-sage"> · {REPORT_STATUS_LABELS[r.status]}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h2 className="font-semibold">Moderation history</h2>
            {listing.moderationHistory.length === 0 ? <p className="mt-1 text-sage">No administrative decisions yet.</p> : (
              <ol className="mt-1 space-y-2 border-l border-line pl-3">
                {listing.moderationHistory.map((entry) => (
                  <li key={entry.id}>
                    <p className="font-medium">{auditActionLabel(entry.action)}</p>
                    <p className="text-xs text-sage">{entry.admin.fullName} · {formatDateTime(entry.at)}{entry.details?.from && ` · ${entry.details.from} → ${entry.details.to}`}</p>
                    {entry.reason && <p className="text-sage">“{entry.reason}”</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>

      <ReasonDialog open={Boolean(dialog)} title={dialog ? DECISIONS[dialog].title : ''} confirmLabel={dialog ? DECISIONS[dialog].confirm : ''}
        tone={dialog ? DECISIONS[dialog].tone : 'primary'} onConfirm={decide} onClose={() => setDialog(null)}>
        {dialog && (
          <>
            <p>{DECISIONS[dialog].text}</p>
            {dialog === 'reject' && openBookings > 0 && (
              <p className="mt-2 border-l-4 border-warn bg-warn-bg px-2 py-1 text-warn">
                {openBookings} booking{openBookings === 1 ? ' is' : 's are'} still open. Review each one from its booking page.
              </p>
            )}
          </>
        )}
      </ReasonDialog>
    </div>
  );
}
