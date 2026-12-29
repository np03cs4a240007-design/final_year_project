// Owner workspace: what needs attention, listing counts by status, and a compact
// management table (stacked rows on small screens).
import { MapPinOff, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listMyEquipment } from '../../api/equipment.js';
import EquipmentImage from '../../components/EquipmentImage.jsx';
import FormMessage from '../../components/FormMessage.jsx';
import ListingStatusControl from '../../components/owner/ListingStatusControl.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { formatInstantDate, formatNPR } from '../../utils/format.js';
import { STATUS_LABELS, formatLocation, formatRate } from '../../utils/listing.js';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'draft', label: 'Drafts' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'suspended', label: 'Suspended' },
];

function StatusText({ status }) {
  // Only statuses that need the owner's attention are emphasised.
  const tone = status === 'suspended' ? 'text-danger font-medium' : status === 'draft' ? 'text-warn font-medium' : 'text-ink';
  return <span className={tone}>{STATUS_LABELS[status]}</span>;
}

function attentionItems(items) {
  const notes = [];
  for (const item of items) {
    if (item.status === 'suspended') notes.push({ item, text: 'was suspended by an administrator.' });
    else if (item.status === 'draft' && item.imageCount === 0) notes.push({ item, text: 'needs a photo before it can be published.' });
    else if (item.status === 'draft') notes.push({ item, text: 'is ready to publish.' });
    else if (item.status === 'inactive' && item.openBookingCount > 0) {
      notes.push({ item, text: `is inactive but still has ${item.openBookingCount} open booking${item.openBookingCount === 1 ? '' : 's'}.` });
    }
  }
  return notes;
}

function LoadingRows() {
  return (
    <div aria-hidden="true" className="divide-y divide-line border-y border-line">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex gap-4 py-3">
          <div className="h-12 w-16 animate-pulse bg-line" />
          <div className="flex-1 space-y-2 py-1">
            <div className="h-4 w-1/3 animate-pulse rounded bg-line" />
            <div className="h-3 w-1/4 animate-pulse rounded bg-line" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function OwnerDashboardPage() {
  const [filter, setFilter] = useState('');
  const [message, setMessage] = useState(null);
  // Counts and attention items always come from the unfiltered list.
  const all = useAsync((signal) => listMyEquipment({ signal }), []);
  const items = (all.data?.items ?? []).filter((item) => !filter || item.status === filter);
  const counts = all.data?.counts;

  function handleStatusChanged(result) {
    const { listing } = result;
    setMessage({
      tone: 'success',
      text: listing.status === 'active'
        ? `“${listing.title}” is published and now appears in search.`
        : `“${listing.title}” was deactivated.${result.openBookingCount > 0 ? ` Its ${result.openBookingCount} open booking(s) were kept.` : ''}`,
    });
    all.reload();
  }

  const attention = all.data ? attentionItems(all.data.items) : [];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">My listings</h1>
          <p className="mt-1 text-sm text-sage">Manage your equipment, prices, photos and pickup points.</p>
        </div>
        <Link to="/owner/listings/new" className="inline-flex h-10 items-center gap-2 rounded bg-forest px-4 text-sm font-medium text-on-primary hover:bg-forest-dark">
          <Plus aria-hidden="true" size={17} />List equipment
        </Link>
      </div>

      <div className="mt-4">
        <FormMessage tone={message?.tone}>{message?.text}</FormMessage>
      </div>

      {attention.length > 0 && (
        <section aria-labelledby="attention-heading" className="mt-6 border-l-4 border-warn bg-warn-bg px-4 py-3">
          <h2 id="attention-heading" className="text-sm font-semibold text-warn">Needs your attention</h2>
          <ul className="mt-1 space-y-1 text-sm">
            {attention.map(({ item, text }) => (
              <li key={item.id}>
                <Link to={`/owner/listings/${item.id}/edit`} className="font-medium underline underline-offset-2">{item.title}</Link> {text}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div role="group" aria-label="Filter by status" className="-mx-4 mt-6 flex gap-x-5 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        {FILTERS.map((option) => {
          const count = option.value ? counts?.[option.value] : counts?.total;
          const selected = filter === option.value;
          return (
            <button
              key={option.value || 'all'}
              type="button"
              aria-pressed={selected}
              onClick={() => setFilter(option.value)}
              className={`-mb-px h-11 shrink-0 border-b-2 text-sm ${selected ? 'border-forest font-medium text-forest' : 'border-transparent text-sage hover:text-ink'}`}
            >
              {option.label} <span className="tabular-nums">{count ?? '–'}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        {all.status === 'loading' && !all.data && <LoadingRows />}

        {all.status === 'error' && (
          <div role="alert" className="py-4">
            <p className="font-medium text-danger">Your listings could not be loaded.</p>
            <p className="mt-1 text-sm text-sage">{all.error.message}</p>
            <button type="button" onClick={all.reload} className="mt-2 text-sm font-medium text-forest underline underline-offset-4">Try again</button>
          </div>
        )}

        {all.data && counts.total === 0 && (
          <div className="py-10">
            <p className="font-medium">You haven’t listed any equipment yet.</p>
            <p className="mt-1 text-sm text-sage">Create a listing, add a photo and publish it so renters can find it.</p>
            <Link to="/owner/listings/new" className="mt-3 inline-block text-sm font-medium text-forest underline underline-offset-4">
              Create your first listing
            </Link>
          </div>
        )}

        {all.data && counts.total > 0 && items.length === 0 && (
          <p className="py-6 text-sm text-sage">No listings with this status.</p>
        )}

        {items.length > 0 && (
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Your listings</caption>
            <thead className="hidden border-b border-line text-xs uppercase tracking-wide text-sage md:table-header-group">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">Listing</th>
                <th scope="col" className="py-2 pr-4 font-medium">Price</th>
                <th scope="col" className="py-2 pr-4 font-medium">Deposit</th>
                <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                <th scope="col" className="py-2 pr-4 font-medium">Open bookings</th>
                <th scope="col" className="py-2 pr-4 font-medium">Updated</th>
                <th scope="col" className="py-2 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((item) => (
                <tr key={item.id} className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1 py-3 md:table-row">
                  <td className="row-span-3 md:w-[22rem] md:py-3 md:pr-4">
                    <div className="flex items-center gap-3">
                      <EquipmentImage src={item.coverImage?.url} className="w-[4.5rem] shrink-0 md:w-20" muted={item.status !== 'active'} />
                      <div className="hidden min-w-0 md:block">
                        <Link to={`/owner/listings/${item.id}/edit`} className="font-medium hover:underline">{item.title}</Link>
                        <p className="text-xs text-sage">{item.category.name} · {formatLocation(item.location)}</p>
                        {!item.hasPickupPoint && <p className="inline-flex items-center gap-1 text-xs text-sage"><MapPinOff aria-hidden="true" size={12} />Not on the map: no pickup point</p>}
                      </div>
                    </div>
                  </td>
                  <td className="md:hidden">
                    <Link to={`/owner/listings/${item.id}/edit`} className="font-medium hover:underline">{item.title}</Link>
                    <p className="text-xs text-sage">{item.category.name} · {formatLocation(item.location)}</p>
                        {!item.hasPickupPoint && <p className="inline-flex items-center gap-1 text-xs text-sage"><MapPinOff aria-hidden="true" size={12} />Not on the map: no pickup point</p>}
                  </td>
                  <td className="text-sm md:py-3 md:pr-4">
                    {formatRate(item.rentalRate, item.pricingUnit)}
                    <span className="text-sage md:hidden"> · {formatNPR(item.depositAmount)} deposit · </span>
                    <span className="md:hidden"><StatusText status={item.status} /></span>
                  </td>
                  <td className="hidden md:table-cell md:py-3 md:pr-4">{formatNPR(item.depositAmount)}</td>
                  <td className="hidden md:table-cell md:py-3 md:pr-4"><StatusText status={item.status} /></td>
                  <td className="hidden tabular-nums md:table-cell md:py-3 md:pr-4">
                    {item.openBookingCount > 0
                      ? <Link to="/owner/bookings" className="underline underline-offset-2">{item.openBookingCount}</Link>
                      : 0}
                  </td>
                  <td className="hidden text-sage md:table-cell md:py-3 md:pr-4">{formatInstantDate(item.updatedAt)}</td>
                  <td className="col-start-2 md:py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <Link to={`/owner/listings/${item.id}/edit`} className="text-sm font-medium text-forest underline underline-offset-4">Edit</Link>
                      <Link to={`/owner/availability?listing=${item.id}`} className="text-sm font-medium text-forest underline underline-offset-4">Availability</Link>
                      {item.status === 'active' && (
                        <Link to={`/equipment/${item.id}`} className="text-sm font-medium text-forest underline underline-offset-4">View</Link>
                      )}
                      <ListingStatusControl
                        listing={item}
                        imageCount={item.imageCount}
                        openBookingCount={item.openBookingCount}
                        onChanged={handleStatusChanged}
                        size="sm"
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
