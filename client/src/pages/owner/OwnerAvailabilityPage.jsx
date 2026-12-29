// Availability management: the owner blocks periods when a listing cannot be rented
// (servicing, own use). Blocked days make the listing unavailable in search and refuse booking
// requests; the server refuses blocks over confirmed rentals and says when pending requests
// are affected. Past blocks are kept as history.
import { CalendarX, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { listMyEquipment } from '../../api/equipment.js';
import { addBlockedDates, listBlockedDates, removeBlockedDates } from '../../api/owner.js';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import FormMessage from '../../components/FormMessage.jsx';
import TextField, { inputClass } from '../../components/form/TextField.jsx';
import PageTitle from '../../components/ui/PageTitle.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { formatWhen } from '../../utils/booking.js';
import { formatDate, todayInNepal } from '../../utils/format.js';
import { STATUS_LABELS } from '../../utils/listing.js';

function BlockForm({ listingId, onAdded }) {
  const today = todayInNepal();
  const [values, setValues] = useState({ startDate: '', endDate: '', reason: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const set = (field) => (event) => {
    setValues((v) => ({ ...v, [field]: event.target.value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  async function submit(event) {
    event.preventDefault();
    const found = {};
    if (!values.startDate) found.startDate = 'Choose the first day.';
    else if (values.startDate < today) found.startDate = 'Blocked dates cannot start in the past.';
    if (!values.endDate) found.endDate = 'Choose the last day.';
    else if (values.startDate && values.endDate < values.startDate) found.endDate = 'The last day must be on or after the first day.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await addBlockedDates(listingId, { ...values, reason: values.reason.trim() || null });
      setValues({ startDate: '', endDate: '', reason: '' });
      setMessage({
        tone: result.pendingRequestsAffected > 0 ? 'error' : 'success',
        text: result.pendingRequestsAffected > 0
          ? `Dates blocked. ${result.pendingRequestsAffected} pending request${result.pendingRequestsAffected === 1 ? ' overlaps' : 's overlap'} them and can no longer be approved; decline ${result.pendingRequestsAffected === 1 ? 'it' : 'them'} in Bookings.`
          : 'Dates blocked. Renters now see them as unavailable.',
      });
      onAdded(result);
    } catch (error) {
      const fields = Object.fromEntries((error.details ?? []).filter((d) => d.field).map((d) => [d.field, d.message]));
      setErrors(fields);
      setMessage({ tone: 'error', text: error.code === 'VALIDATION_ERROR' ? 'Check the dates.' : error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="rounded border border-line bg-surface p-4">
      <h2 className="font-semibold">Block dates</h2>
      <p className="text-sm text-sage">Whole days, Nepal time. Confirmed rentals cannot be blocked.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <TextField id="block-start" label="First day" type="date" min={today} value={values.startDate} onChange={set('startDate')} error={errors.startDate} />
        <TextField id="block-end" label="Last day" type="date" min={values.startDate || today} value={values.endDate} onChange={set('endDate')} error={errors.endDate} />
      </div>
      <div className="mt-3">
        <TextField id="block-reason" label="Reason (optional, only you see it)" maxLength={255} placeholder="e.g. Servicing"
          value={values.reason} onChange={set('reason')} error={errors.reason} />
      </div>
      <div className="mt-3"><FormMessage tone={message?.tone}>{message?.text}</FormMessage></div>
      <button type="submit" disabled={busy} className="mt-3 inline-flex h-10 items-center gap-2 rounded bg-forest px-4 text-sm font-medium text-on-primary hover:bg-forest-dark disabled:opacity-60">
        <CalendarX aria-hidden="true" size={16} />{busy ? 'Saving…' : 'Block these dates'}
      </button>
    </form>
  );
}

function ListingAvailability({ listingId }) {
  const { status, data, error, reload, setData } = useAsync((signal) => listBlockedDates(listingId, { signal }), [listingId]);
  const [removing, setRemoving] = useState(null);
  const [removeState, setRemoveState] = useState({ busy: false, error: null });

  if (status === 'loading' && !data) return <p role="status" className="text-sage">Loading availability…</p>;
  if (error && !data) {
    return (
      <div role="alert">
        <p className="text-danger">Availability could not be loaded. {error.message}</p>
        <button type="button" onClick={reload} className="mt-1 text-sm font-medium text-forest underline underline-offset-4">Try again</button>
      </div>
    );
  }

  async function confirmRemove() {
    setRemoveState({ busy: true, error: null });
    try {
      setData(await removeBlockedDates(listingId, removing.id));
      setRemoving(null);
      setRemoveState({ busy: false, error: null });
    } catch (removeError) {
      setRemoveState({ busy: false, error: removeError.message });
    }
  }

  const upcoming = data.blocks.filter((b) => !b.ended).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = data.blocks.filter((b) => b.ended);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-5">
        <section aria-labelledby="blocks-heading">
          <h2 id="blocks-heading" className="font-semibold">Blocked periods <span className="font-normal text-sage">({upcoming.length})</span></h2>
          {upcoming.length === 0 ? <p className="mt-1 text-sm text-sage">No dates are blocked. The listing can be booked on any free day.</p> : (
            <ul className="mt-2 divide-y divide-line rounded border border-line bg-surface">
              {upcoming.map((block) => (
                <li key={block.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                  <div>
                    <p className="font-medium">{formatDate(block.startDate)}{block.endDate !== block.startDate && ` – ${formatDate(block.endDate)}`}</p>
                    {block.reason && <p className="text-sage">{block.reason}</p>}
                  </div>
                  <button type="button" onClick={() => { setRemoving(block); setRemoveState({ busy: false, error: null }); }}
                    className="inline-flex h-9 items-center gap-1.5 rounded px-2 text-danger hover:bg-danger-bg">
                    <Trash2 aria-hidden="true" size={16} />Remove<span className="sr-only"> block from {block.startDate}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="booked-heading">
          <h2 id="booked-heading" className="font-semibold">Confirmed rentals <span className="font-normal text-sage">({data.bookings.length})</span></h2>
          {data.bookings.length === 0 ? <p className="mt-1 text-sm text-sage">No confirmed or active rentals from today on.</p> : (
            <ul className="mt-2 divide-y divide-line rounded border border-line bg-surface text-sm">
              {data.bookings.map((b) => (
                <li key={b.id} className="px-3 py-2.5">
                  <Link to={`/bookings/${b.id}`} className="font-mono text-xs underline">{b.reference}</Link>
                  <p>{formatWhen(b.startAt)} → {formatWhen(b.endAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        {past.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-sage">Past blocked periods ({past.length})</summary>
            <ul className="mt-2 space-y-1 text-sage">
              {past.map((b) => <li key={b.id}>{formatDate(b.startDate)} – {formatDate(b.endDate)}{b.reason ? ` · ${b.reason}` : ''}</li>)}
            </ul>
          </details>
        )}
      </div>
      <BlockForm listingId={listingId} onAdded={setData} />

      <ConfirmDialog open={Boolean(removing)} title="Remove this blocked period?" confirmLabel="Remove" busy={removeState.busy}
        error={removeState.error} onConfirm={confirmRemove} onCancel={() => setRemoving(null)}>
        {removing && <p>{formatDate(removing.startDate)} – {formatDate(removing.endDate)} becomes bookable again.</p>}
      </ConfirmDialog>
    </div>
  );
}

export default function OwnerAvailabilityPage() {
  const [params, setParams] = useSearchParams();
  const listings = useAsync((signal) => listMyEquipment({ signal }), []);
  const items = listings.data?.items ?? [];
  const selected = params.get('listing') ?? (items[0] ? String(items[0].id) : '');

  return (
    <div>
      <PageTitle title="Availability" description="Block the days a listing cannot be rented. Renters see them as unavailable, and booking requests for them are refused." />
      {listings.status === 'loading' && !listings.data && <p role="status" className="text-sage">Loading your listings…</p>}
      {listings.error && (
        <div role="alert">
          <p className="text-danger">Your listings could not be loaded. {listings.error.message}</p>
          <button type="button" onClick={listings.reload} className="mt-1 text-sm font-medium text-forest underline underline-offset-4">Try again</button>
        </div>
      )}
      {listings.data && items.length === 0 && (
        <p className="rounded border border-dashed border-line p-4 text-sm text-sage">
          You have no listings yet. <Link to="/owner/listings/new" className="font-medium text-forest underline">List equipment</Link> first.
        </p>
      )}
      {items.length > 0 && (
        <>
          <div className="mb-5 max-w-md">
            <label htmlFor="availability-listing" className="block text-sm font-medium">Listing</label>
            <select id="availability-listing" value={selected} onChange={(event) => setParams({ listing: event.target.value })} className={`${inputClass} border-line`}>
              {items.map((item) => <option key={item.id} value={item.id}>{item.title} ({STATUS_LABELS[item.status]})</option>)}
            </select>
          </div>
          {selected && <ListingAvailability key={selected} listingId={selected} />}
        </>
      )}
    </div>
  );
}
