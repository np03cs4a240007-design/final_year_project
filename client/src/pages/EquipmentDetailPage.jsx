// Public listing details: everything a renter needs before deciding, with the price,
// deposit, date check and booking action kept together in the side panel.
import { ArrowLeft, CalendarDays, Images } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { getEquipment } from '../api/equipment.js';
import EquipmentImage from '../components/EquipmentImage.jsx';
import AvailabilityCalendar from '../components/booking/AvailabilityCalendar.jsx';
import BookingPanel from '../components/booking/BookingPanel.jsx';
import ReportProblemButton from '../components/report/ReportProblemButton.jsx';
import PickupMap from '../components/map/PickupMap.jsx';
import ListingReviews from '../components/review/ListingReviews.jsx';
import { RatingSummary } from '../components/review/Stars.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { useAuth } from '../hooks/useAuth.js';
import { formatInstantDate, formatNPR } from '../utils/format.js';
import { CONDITION_HINTS, CONDITION_LABELS, STATUS_LABELS, formatLocation, formatRate, formatRentalLimits } from '../utils/listing.js';

function Gallery({ images, title }) {
  const [selected, setSelected] = useState(0);
  if (images.length === 0) return <EquipmentImage alt="" className="rounded" />;
  const current = images[Math.min(selected, images.length - 1)];

  return (
    <div>
      <div className="relative">
        <EquipmentImage src={current.url} alt={`${title}, photo ${selected + 1} of ${images.length}`} className="rounded" />
        {images.length > 1 && (
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded bg-ink/70 px-2 py-0.5 text-xs text-paper">
            <Images aria-hidden="true" size={13} />{selected + 1} / {images.length}
          </span>
        )}
      </div>
      {images.length > 1 && (
        <ul className="mt-2 grid grid-cols-5 gap-2 sm:grid-cols-6" aria-label="Photos">
          {images.map((image, index) => (
            <li key={image.id}>
              <button type="button" onClick={() => setSelected(index)} aria-pressed={index === selected}
                aria-label={`Show photo ${index + 1} of ${images.length}`}
                className={`block w-full overflow-hidden rounded border-2 ${index === selected ? 'border-forest' : 'border-transparent hover:border-line'}`}>
                <EquipmentImage src={image.url} alt="" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DetailRow({ label, children }) {
  return (
    <div className="flex justify-between gap-4 py-2">
      <dt className="text-sage">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

export default function EquipmentDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const { status, data: listing, error, reload } = useAsync((signal) => getEquipment(id, { signal }), [id]);
  const backTo = location.state?.backTo;

  const backLink = (
    <Link to={backTo ?? '/explore'} className="inline-flex min-h-10 items-center gap-1 text-sm text-sage hover:text-ink">
      <ArrowLeft aria-hidden="true" size={16} />{backTo ? 'Back to results' : 'Explore equipment'}
    </Link>
  );

  if (status === 'loading' && !listing) {
    return (
      <div>
        {backLink}
        <div aria-busy="true" className="mt-4 grid gap-8 lg:grid-cols-[1fr_22rem]">
          <span className="sr-only">Loading listing…</span>
          <div className="aspect-[4/3] animate-pulse rounded bg-surface-raised" />
          <div className="space-y-3">
            <div className="h-6 w-2/3 animate-pulse rounded bg-surface-raised" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-surface-raised" />
            <div className="h-24 animate-pulse rounded bg-surface-raised" />
          </div>
        </div>
      </div>
    );
  }

  if (error && !listing) {
    const notFound = error.status === 404;
    return (
      <section role="alert" className="max-w-xl">
        {backLink}
        <h1 className="mt-4 text-xl font-semibold">{notFound ? 'This listing is not available' : 'The listing could not be loaded'}</h1>
        <p className="mt-2 text-sage">{notFound ? 'It may have been paused or removed by its owner.' : error.message}</p>
        {!notFound && (
          <button type="button" onClick={reload} className="mt-4 text-sm font-medium text-forest underline underline-offset-4">Try again</button>
        )}
      </section>
    );
  }

  const hasDeposit = Number(listing.depositAmount) > 0;
  // Renters on phones get a bar above the bottom navigation that jumps to the booking panel.
  const canBook = listing.bookable.allowed && !listing.viewerCanManage;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        {backLink}
        <span aria-hidden="true" className="text-sage">/</span>
        <Link to={`/explore?category=${listing.category.slug}`} className="text-sage hover:text-ink">{listing.category.name}</Link>
      </div>

      {listing.viewerCanManage && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded border-l-4 border-forest bg-forest-tint px-4 py-3 text-sm">
          <span>
            {user?.id === listing.owner.id ? 'This is your listing' : 'You are viewing this listing as an administrator'}
            {' · '}Status: <strong>{STATUS_LABELS[listing.status]}</strong>
            {listing.status !== 'active' && ' (renters cannot see it)'}
          </span>
          <Link to={`/owner/listings/${listing.id}/edit`} className="font-medium text-forest underline underline-offset-4">Edit listing</Link>
        </div>
      )}

      <div className={`mt-3 grid gap-8 lg:grid-cols-[1fr_22rem] ${canBook ? 'pb-16 lg:pb-0' : ''}`}>
        <div className="min-w-0">
          <Gallery images={listing.images} title={listing.title} />

          <div className="mt-6">
            <div className="flex flex-wrap items-start gap-3">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{listing.title}</h1>
              {listing.isDemoData && <span className="mt-1 rounded border border-line px-1.5 text-[11px] uppercase tracking-wide text-sage">Demo data</span>}
            </div>
            <p className="mt-1 text-sage">
              {[listing.brand, listing.model].filter(Boolean).join(' ')}
              {(listing.brand || listing.model) && ' · '}
              {listing.category.name} · {formatLocation(listing.location)}
            </p>
            <a href="#listing-reviews-heading" className="mt-1 inline-block hover:underline">
              <RatingSummary rating={listing.rating} />
            </a>
            {/* Phones: the key facts straight after the title, before the long description. */}
            <p className="mt-3 lg:hidden">
              <span className="text-lg font-semibold">{formatRate(listing.rentalRate, listing.pricingUnit)}</span>
              <span className="text-sm text-sage"> · {hasDeposit ? `${formatNPR(listing.depositAmount)} refundable deposit` : 'no deposit'} · {CONDITION_LABELS[listing.condition]} condition</span>
            </p>
            <p className="mt-4 whitespace-pre-line leading-relaxed">{listing.description}</p>
          </div>

          {listing.specifications.length > 0 && (
            <section className="mt-8" aria-labelledby="specs-heading">
              <h2 id="specs-heading" className="font-semibold">Specifications</h2>
              <dl className="mt-2 divide-y divide-line border-y border-line text-sm">
                {listing.specifications.map((spec) => (
                  <div key={spec.name} className="grid grid-cols-[minmax(0,10rem)_1fr] gap-4 py-2">
                    <dt className="text-sage">{spec.name}</dt>
                    <dd>{spec.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <section className="mt-8 border-t border-line pt-4 text-sm" aria-labelledby="pickup-heading">
            <h2 id="pickup-heading" className="font-semibold">Pickup area</h2>
            <p className="mt-1">{formatLocation(listing.location)}</p>
            {listing.approxLocation ? (
              <>
                <p className="text-sage">
                  The circle shows the approximate area (within about {listing.approxLocation.precisionKm} km). The exact pickup point
                  {listing.viewerCanManage ? ' is shown in your listing editor; renters see it' : ' is shared'} once the owner confirms a booking.
                </p>
                <div className="mt-2">
                  <PickupMap approx={listing.approxLocation} label={`Approximate pickup area for ${listing.title}`} />
                </div>
              </>
            ) : (
              <p className="text-sage">The owner has not placed this listing on the map. The exact pickup details are shared once a booking is confirmed.</p>
            )}
          </section>

          <section className="mt-8 border-t border-line pt-4 text-sm" aria-labelledby="owner-heading">
            <h2 id="owner-heading" className="font-semibold">Owner</h2>
            <p className="mt-1">{listing.owner.fullName}</p>
            <p className="text-sage">
              {listing.owner.city ? `${listing.owner.city} · ` : ''}Member since {formatInstantDate(listing.owner.memberSince)}
            </p>
            <p className="mt-1"><RatingSummary rating={listing.owner.rating} emptyText="No owner reviews yet" /></p>
            <p className="mt-1 text-xs text-sage">Owners’ contact details are not shown publicly.</p>
            {user && user.role !== 'admin' && user.id !== listing.owner.id && (
              <div className="mt-2">
                <ReportProblemButton buttonLabel="Report this listing" defaultCategory="misleading_listing"
                  targets={[{ targetType: 'equipment', targetId: listing.id, label: listing.title }]} />
              </div>
            )}
          </section>

          <div className="mt-8 border-t border-line pt-4">
            <ListingReviews equipmentId={listing.id} />
          </div>
        </div>

        <aside id="book" className="scroll-mt-20 lg:sticky lg:top-24 lg:self-start" aria-label="Price, availability and booking">
          <div className="rounded border border-line bg-surface p-4 sm:p-5">
            <p className="text-2xl font-semibold">{formatRate(listing.rentalRate, listing.pricingUnit)}</p>
            <p className="mt-1 text-sm text-sage">
              {hasDeposit ? `Plus a refundable security deposit of ${formatNPR(listing.depositAmount)}.` : 'No security deposit.'}
            </p>

            <dl className="mt-4 divide-y divide-line border-y border-line text-sm">
              <DetailRow label="Rental length">{formatRentalLimits(listing.minRentalDays, listing.maxRentalDays)}</DetailRow>
              <DetailRow label="Condition">
                <span title={CONDITION_HINTS[listing.condition]}>{CONDITION_LABELS[listing.condition]}</span>
              </DetailRow>
              <DetailRow label="Pickup">{formatLocation(listing.location)}</DetailRow>
            </dl>

            <div className="mt-5 border-t border-line pt-4">
              {!listing.bookable.allowed ? (
                <>
                  <p role="status" className="text-sm font-medium text-warn">{listing.bookable.reason}</p>
                  <div className="mt-4"><AvailabilityCalendar periods={listing.unavailablePeriods} /></div>
                </>
              ) : listing.viewerCanManage ? (
                <>
                  <p className="text-sm text-sage">Days when this item is booked or blocked:</p>
                  <div className="mt-2"><AvailabilityCalendar periods={listing.unavailablePeriods} /></div>
                </>
              ) : (
                <BookingPanel listing={listing} onAvailabilityChanged={reload} />
              )}
            </div>
          </div>
        </aside>
      </div>

      {canBook && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-line bg-surface px-4 py-2 lg:hidden">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold">{formatRate(listing.rentalRate, listing.pricingUnit)}</p>
              <p className="truncate text-xs text-sage">{hasDeposit ? `+ ${formatNPR(listing.depositAmount)} deposit` : 'No deposit'}</p>
            </div>
            <a href="#book" className="inline-flex h-11 shrink-0 items-center gap-2 rounded bg-forest px-4 text-sm font-medium text-on-primary hover:bg-forest-dark">
              <CalendarDays aria-hidden="true" size={17} />Choose dates
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
