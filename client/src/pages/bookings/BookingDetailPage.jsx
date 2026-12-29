// One booking, seen by its renter, the listing owner or an administrator.
// Shows the agreed period and price snapshot, the status timeline, and only the actions
// the server says this viewer may take.
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { getBooking } from '../../api/bookings.js';
import { getConditionReports } from '../../api/condition.js';
import EquipmentImage from '../../components/EquipmentImage.jsx';
import FormMessage from '../../components/FormMessage.jsx';
import BookingActions from '../../components/booking/BookingActions.jsx';
import BookingStatusText from '../../components/booking/BookingStatusText.jsx';
import BookingSummary from '../../components/booking/BookingSummary.jsx';
import ConditionReportsPanel from '../../components/condition/ConditionReportsPanel.jsx';
import HandoverPanel from '../../components/handover/HandoverPanel.jsx';
import ReportProblemButton from '../../components/report/ReportProblemButton.jsx';
import BookingReviewPanel from '../../components/review/BookingReviewPanel.jsx';
import PickupMap from '../../components/map/PickupMap.jsx';
import PaymentPanel from '../../components/payment/PaymentPanel.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import {
  ACTOR_LABELS, BOOKING_STATUS_HELP, BOOKING_STATUS_LABELS, HISTORY_LABELS, formatDuration, formatWhen,
} from '../../utils/booking.js';
import { STAGE_PHRASES } from '../../utils/condition.js';
import { formatNPR } from '../../utils/format.js';
import { osmLink } from '../../utils/geo.js';
import { formatLocation, formatRate } from '../../utils/listing.js';

function Row({ label, children }) {
  return (
    <div className="flex justify-between gap-4 py-2">
      <dt className="text-sage">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function Party({ title, person, shared }) {
  return (
    <div>
      <h3 className="text-sm text-sage">{title}</h3>
      <p className="font-medium">{person.fullName}</p>
      {person.city && <p className="text-sm text-sage">{person.city}</p>}
      {shared ? (
        <p className="mt-1 text-sm">
          {person.phone && <><a href={`tel:${person.phone}`} className="underline underline-offset-2">{person.phone}</a><br /></>}
          <a href={`mailto:${person.email}`} className="break-all underline underline-offset-2">{person.email}</a>
        </p>
      ) : (
        <p className="mt-1 text-xs text-sage">Contact details are shared once the booking is confirmed.</p>
      )}
    </div>
  );
}

export default function BookingDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const [message, setMessage] = useState(location.state?.flash ? { tone: 'success', text: location.state.flash } : null);
  const { status, data: booking, error, reload, setData } = useAsync((signal) => getBooking(id, { signal }), [id]);
  // Condition reports follow the booking: refetched whenever its status changes.
  const conditionState = useAsync((signal) => getConditionReports(id, { signal }), [id, booking?.status]);

  if (status === 'loading' && !booking) {
    return <p role="status" className="text-sage">Loading booking…</p>;
  }
  if (error && !booking) {
    return (
      <section role="alert" className="max-w-xl">
        <h1 className="text-xl font-semibold">{error.status === 404 ? 'Booking not found' : 'The booking could not be loaded'}</h1>
        <p className="mt-2 text-sage">{error.status === 404 ? 'It does not exist, or it belongs to another account.' : error.message}</p>
        {error.status !== 404 && <button type="button" onClick={reload} className="mt-3 text-sm font-medium text-forest underline underline-offset-4">Try again</button>}
      </section>
    );
  }

  const isOwnerView = booking.viewerRole === 'owner';
  const backTo = isOwnerView ? '/owner/bookings' : booking.viewerRole === 'renter' ? '/rentals' : '/explore';
  const shared = ['approved', 'active', 'returned', 'completed'].includes(booking.status);

  function handleChanged(updated, action) {
    if (!updated) {
      reload();
      return;
    }
    setData(updated);
    const text = {
      approve: 'Request approved. The dates are now reserved for this renter.',
      reject: 'Request declined. The dates are free again.',
      cancel: 'Booking cancelled. The dates are free again.',
    }[action];
    setMessage({ tone: 'success', text });
  }

  return (
    <div className="max-w-5xl">
      <Link to={backTo} className="inline-flex min-h-10 items-center gap-1 text-sm text-sage hover:text-ink">
        <ArrowLeft aria-hidden="true" size={16} />{isOwnerView ? 'Bookings and rentals' : booking.viewerRole === 'renter' ? 'My bookings' : 'Explore'}
      </Link>

      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-sm text-sage">{booking.reference}</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{booking.equipment.title}</h1>
          <p className="mt-1">
            <BookingStatusText status={booking.status} viewerRole={booking.viewerRole} />
            <span className="text-sage"> · {BOOKING_STATUS_HELP[booking.status]}</span>
          </p>
          {booking.status === 'pending' && booking.expiresAt && (
            <p className="mt-1 text-sm text-sage">
              {isOwnerView ? 'Decide by' : 'The owner has until'} {formatWhen(booking.expiresAt)}{isOwnerView ? '' : ' to respond'}.
            </p>
          )}
        </div>
        <BookingActions booking={booking} onChanged={handleChanged} />
      </div>

      <div className="mt-4">
        <FormMessage tone={message?.tone}>{message?.text}</FormMessage>
      </div>

      <div className="mt-4"><BookingSummary booking={booking} /></div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-8">
          <section aria-labelledby="period-heading">
            <h2 id="period-heading" className="font-semibold">Rental period <span className="font-normal text-sage">(Nepal time)</span></h2>
            <dl className="mt-2 divide-y divide-line border-y border-line text-sm">
              <Row label="Pickup">{formatWhen(booking.startAt)}</Row>
              <Row label="Return">{formatWhen(booking.endAt)}</Row>
              <Row label="Duration">
                {formatDuration(Math.round((new Date(booking.endAt) - new Date(booking.startAt)) / 60_000))}
                {booking.rentalDays * 1440 !== Math.round((new Date(booking.endAt) - new Date(booking.startAt)) / 60_000) && (
                  <span className="block text-xs text-sage">charged as {booking.rentalDays} days</span>
                )}
              </Row>
              <Row label="Pickup location">{formatLocation(booking.equipment.location)}</Row>
            </dl>
          </section>

          <HandoverPanel booking={booking} condition={conditionState.data} />

          {['approved', 'active', 'returned', 'completed'].includes(booking.status) || booking.history.some((h) => h.kind !== 'status') ? (
            <ConditionReportsPanel condition={conditionState.data} status={conditionState.status} error={conditionState.error} onRetry={conditionState.reload} />
          ) : null}

          <section aria-labelledby="price-heading">
            <h2 id="price-heading" className="font-semibold">Agreed price</h2>
            <p className="text-xs text-sage">Fixed when the request was made. Later listing changes don’t affect it.</p>
            <dl className="mt-2 divide-y divide-line border-y border-line text-sm">
              <Row label={`${formatRate(booking.pricing.dailyRate, booking.pricing.pricingUnit)} × ${booking.pricing.rentalDays} day${booking.pricing.rentalDays === 1 ? '' : 's'}`}>
                {formatNPR(booking.pricing.rentalAmount)}
              </Row>
              <Row label="Refundable security deposit">{formatNPR(booking.pricing.depositAmount)}</Row>
              <Row label={<span className="font-semibold text-ink">Total, including deposit</span>}>
                <span className="font-semibold">{formatNPR(booking.pricing.totalDue)}</span>
              </Row>
            </dl>
          </section>

          {/* Recording the last payment can complete a returned booking: refresh it then. */}
          <BookingReviewPanel bookingId={booking.id} bookingStatus={booking.status} />

          <PaymentPanel bookingId={booking.id} bookingStatus={booking.status} onBookingStatus={(next) => next !== booking.status && reload()} />

          {(booking.renterNote || booking.ownerNote) && (
            <section aria-labelledby="notes-heading" className="space-y-3 text-sm">
              <h2 id="notes-heading" className="font-semibold">Messages</h2>
              {booking.renterNote && <blockquote className="border-l-2 border-line pl-3"><p className="text-xs text-sage">From the renter</p><p className="whitespace-pre-line">{booking.renterNote}</p></blockquote>}
              {booking.ownerNote && <blockquote className="border-l-2 border-line pl-3"><p className="text-xs text-sage">From the owner</p><p className="whitespace-pre-line">{booking.ownerNote}</p></blockquote>}
            </section>
          )}

          <section aria-labelledby="pickup-heading" className="text-sm">
            <h2 id="pickup-heading" className="font-semibold">Pickup</h2>
            {booking.pickup ? (
              // Shared with the renter, owner and administrators once the booking is confirmed:
              // the point and address agreed when the owner approved it.
              <>
                {booking.pickup.address && <p className="mt-1">{booking.pickup.address}</p>}
                {booking.pickupInstructions && <p className="mt-1 whitespace-pre-line">{booking.pickupInstructions}</p>}
                {booking.pickup.point ? (
                  <>
                    <div className="mt-2">
                      <PickupMap exact={booking.pickup.point} label={`Pickup point for booking ${booking.reference}`} />
                    </div>
                    <p className="mt-1 text-xs text-sage">
                      {booking.pickup.point.latitude.toFixed(5)}, {booking.pickup.point.longitude.toFixed(5)} ·{' '}
                      <a href={osmLink(booking.pickup.point)} target="_blank" rel="noreferrer" className="underline underline-offset-2">Open in OpenStreetMap</a>
                      {' '}· Agreed when the booking was confirmed. Only you, the other party and EquipShare administrators can see it.
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-sage">
                    {formatLocation(booking.equipment.location)}. The owner had not set a map point for this listing when the booking was confirmed; arrange the exact spot with them.
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="mt-1">{formatLocation(booking.equipment.location)}</p>
                <p className="text-sage">
                  {booking.status === 'pending'
                    ? 'The exact pickup point and instructions are shared once the owner confirms this booking.'
                    : 'Exact pickup details are only shared for confirmed bookings.'}
                </p>
                {booking.approxLocation && (
                  <div className="mt-2">
                    <PickupMap approx={booking.approxLocation} label={`Approximate pickup area for booking ${booking.reference}`} />
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <Link to={`/equipment/${booking.equipment.id}`} className="block">
            <EquipmentImage src={booking.equipment.coverImage?.url} alt="" />
            <span className="mt-1 block text-sm underline underline-offset-2">View listing</span>
          </Link>

          <div className="space-y-4 border-t border-line pt-4">
            {booking.viewerRole !== 'renter' && <Party title="Renter" person={booking.renter} shared={shared} />}
            {booking.viewerRole !== 'owner' && <Party title="Owner" person={booking.owner} shared={shared} />}
          </div>

          {(booking.viewerRole === 'renter' || booking.viewerRole === 'owner') && (
            <div className="border-t border-line pt-4">
              <ReportProblemButton
                defaultCategory={booking.viewerRole === 'owner' ? 'late_return' : 'damage'}
                targets={[
                  { targetType: 'booking', targetId: booking.id, label: `This booking (${booking.reference})` },
                  ...(booking.viewerRole === 'renter'
                    ? [{ targetType: 'user', targetId: booking.owner.id, label: `The owner, ${booking.owner.fullName}` }]
                    : [{ targetType: 'user', targetId: booking.renter.id, label: `The renter, ${booking.renter.fullName}` }]),
                ]}
              />
            </div>
          )}

          <section aria-labelledby="history-heading" className="border-t border-line pt-4">
            <h2 id="history-heading" className="text-sm font-semibold">History</h2>
            <ol className="mt-2 space-y-3 border-l border-line pl-4 text-sm">
              {booking.history.map((entry, index) => (
                <li key={index} className="relative">
                  <span aria-hidden="true"
                    className={`absolute -left-[1.3rem] top-1.5 h-2 w-2 rounded-full ${entry.kind === 'status' ? 'bg-forest' : 'border border-forest bg-paper'}`} />
                  <p>
                    <span className="font-medium">
                      {entry.kind === 'status'
                        ? HISTORY_LABELS[entry.toStatus] ?? BOOKING_STATUS_LABELS[entry.toStatus]
                        : entry.kind === 'condition_report' ? `Condition ${STAGE_PHRASES[entry.stage]} recorded` : `Condition report ${STAGE_PHRASES[entry.stage]} corrected`}
                    </span>{' '}
                    <span className="text-sage">{ACTOR_LABELS[entry.by]}</span>
                  </p>
                  <p className="text-xs text-sage">{formatWhen(entry.at)}</p>
                  {entry.note && <p className="mt-0.5 text-sage">“{entry.note}”</p>}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
