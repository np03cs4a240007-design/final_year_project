// Pickup/return selection, availability check, price breakdown and the booking request.
// The server checks availability and calculates the price; it checks both again
// (under a lock) when the request is sent, so this panel never decides on its own.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { requestBooking } from '../../api/bookings.js';
import { checkAvailability } from '../../api/equipment.js';
import { useAuth } from '../../hooks/useAuth.js';
import { addDaysToDate, formatDuration, formatWhen, nepalInstant, nepalParts, TIME_OPTIONS } from '../../utils/booking.js';
import { formatNPR, todayInNepal } from '../../utils/format.js';
import { formatRate } from '../../utils/listing.js';
import { inputClass } from '../form/TextField.jsx';
import AvailabilityCalendar from './AvailabilityCalendar.jsx';

// Initial period: explicit startAt/endAt in the URL, or whole days carried over from search.
function initialPeriod(searchParams) {
  const startAt = searchParams.get('startAt');
  const endAt = searchParams.get('endAt');
  if (startAt && endAt && !Number.isNaN(Date.parse(startAt)) && !Number.isNaN(Date.parse(endAt))) {
    const start = nepalParts(startAt);
    const end = nepalParts(endAt);
    return { startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time };
  }
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  if (from && to) return { startDate: from, startTime: '09:00', endDate: addDaysToDate(to, 1), endTime: '09:00' };
  return { startDate: '', startTime: '09:00', endDate: '', endTime: '09:00' };
}

function validatePeriod(period) {
  if (!period.startDate || !period.endDate) return 'Choose a pickup and a return date.';
  const start = new Date(nepalInstant(period.startDate, period.startTime));
  const end = new Date(nepalInstant(period.endDate, period.endTime));
  if (start.getTime() <= Date.now()) return 'The pickup time must be in the future.';
  if (end <= start) return 'The return time must be after the pickup time.';
  return null;
}

function PriceBreakdown({ result }) {
  const { quote } = result;
  return (
    <dl className="mt-2 divide-y divide-line border-y border-line">
      <div className="flex justify-between gap-3 py-1.5">
        <dt className="text-sage">Rental duration</dt>
        <dd className="text-right">
          {formatDuration(result.durationMinutes)}
          {result.durationMinutes % 1440 !== 0 && <span className="block text-xs text-sage">charged as {quote.rentalDays} days</span>}
        </dd>
      </div>
      <div className="flex justify-between gap-3 py-1.5">
        <dt className="text-sage">{formatRate(quote.rentalRate, quote.pricingUnit)} × {quote.rentalDays} day{quote.rentalDays === 1 ? '' : 's'}</dt>
        <dd>{formatNPR(quote.rentalAmount)}</dd>
      </div>
      <div className="flex justify-between gap-3 py-1.5">
        <dt className="text-sage">Refundable security deposit</dt>
        <dd>{formatNPR(quote.depositAmount)}</dd>
      </div>
      <div className="flex justify-between gap-3 py-1.5 font-semibold">
        <dt>Total, including deposit</dt>
        <dd>{formatNPR(quote.totalDue)}</dd>
      </div>
    </dl>
  );
}

export default function BookingPanel({ listing, onAvailabilityChanged }) {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [period, setPeriod] = useState(() => initialPeriod(searchParams));
  const [check, setCheck] = useState({ status: 'idle', result: null, error: null });
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  // Synchronous guard: a fast double click must not send the request twice.
  const inFlight = useRef(false);
  const [sendError, setSendError] = useState(null);
  const autoChecked = useRef(false);
  const today = todayInNepal();

  async function runCheck(nextPeriod = period) {
    const problem = validatePeriod(nextPeriod);
    setSendError(null);
    if (problem) {
      setCheck({ status: 'invalid', result: null, error: problem });
      return;
    }
    const startAt = nepalInstant(nextPeriod.startDate, nextPeriod.startTime);
    const endAt = nepalInstant(nextPeriod.endDate, nextPeriod.endTime);
    setCheck({ status: 'checking', result: null, error: null });
    // Keep the period in the URL so a refresh, a shared link or logging in keeps it.
    setSearchParams({ startAt, endAt }, { replace: true, state: location.state });
    try {
      const result = await checkAvailability(listing.id, { startAt, endAt });
      setCheck({ status: 'done', result, error: null });
    } catch (error) {
      setCheck({ status: 'error', result: null, error: error.details?.[0]?.message ?? error.message });
    }
  }

  useEffect(() => {
    if (!autoChecked.current && period.startDate && period.endDate) {
      autoChecked.current = true;
      runCheck(period);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- check once on arrival
  }, []);

  function update(field) {
    return (event) => {
      const next = { ...period, [field]: event.target.value };
      if (field === 'startDate' && (!next.endDate || next.endDate < next.startDate)) next.endDate = addDaysToDate(next.startDate, 1);
      setPeriod(next);
      // A previous result no longer applies to different times.
      setCheck({ status: 'idle', result: null, error: null });
      setSendError(null);
    };
  }

  async function sendRequest() {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setSendError(null);
    try {
      const booking = await requestBooking({
        equipmentId: listing.id,
        startAt: check.result.startAt,
        endAt: check.result.endAt,
        renterNote: note.trim() || undefined,
      });
      navigate(`/bookings/${booking.id}`, {
        state: { flash: `Request ${booking.reference} sent. The owner has until ${formatWhen(booking.expiresAt)} to respond.` },
      });
    } catch (error) {
      inFlight.current = false;
      setSending(false);
      setSendError(error.message);
      if (error.code === 'BOOKING_CONFLICT') {
        // Someone else got there first: refresh the calendar and the check.
        setCheck({ status: 'done', result: { ...check.result, available: false, reasons: [error.message], conflicts: error.data?.error?.conflicts ?? [] }, error: null });
        onAvailabilityChanged?.();
      }
    }
  }

  const { result } = check;
  const isRenter = auth.status === 'authenticated' && auth.user.role === 'renter';
  const fieldClass = `${inputClass.replace('mt-1 ', '')} border-line text-sm`;

  return (
    <div className="space-y-5">
      <AvailabilityCalendar periods={listing.unavailablePeriods} selection={period} />

      <form onSubmit={(event) => { event.preventDefault(); runCheck(); }} noValidate aria-labelledby="period-heading">
        <h2 id="period-heading" className="text-sm font-semibold">Pickup and return <span className="font-normal text-sage">(Nepal time)</span></h2>
        <fieldset className="mt-2">
          <legend className="text-xs text-sage">Pickup</legend>
          <div className="grid grid-cols-[1fr_6.5rem] gap-2">
            <label className="sr-only" htmlFor="start-date">Pickup date</label>
            <input id="start-date" type="date" min={today} value={period.startDate} onChange={update('startDate')} className={fieldClass} />
            <label className="sr-only" htmlFor="start-time">Pickup time</label>
            <select id="start-time" value={period.startTime} onChange={update('startTime')} className={fieldClass}>
              {TIME_OPTIONS.map((time) => <option key={time}>{time}</option>)}
            </select>
          </div>
        </fieldset>
        <fieldset className="mt-2">
          <legend className="text-xs text-sage">Return</legend>
          <div className="grid grid-cols-[1fr_6.5rem] gap-2">
            <label className="sr-only" htmlFor="end-date">Return date</label>
            <input id="end-date" type="date" min={period.startDate || today} value={period.endDate} onChange={update('endDate')} className={fieldClass} />
            <label className="sr-only" htmlFor="end-time">Return time</label>
            <select id="end-time" value={period.endTime} onChange={update('endTime')} className={fieldClass}>
              {TIME_OPTIONS.map((time) => <option key={time}>{time}</option>)}
            </select>
          </div>
        </fieldset>
        <button type="submit" disabled={check.status === 'checking'}
          className="mt-3 min-h-11 w-full rounded border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-forest-tint disabled:opacity-60">
          {check.status === 'checking' ? 'Checking…' : 'Check availability and price'}
        </button>
      </form>

      <div aria-live="polite" className="text-sm">
        {(check.status === 'invalid' || check.status === 'error') && <p role="alert" className="text-danger">{check.error}</p>}

        {check.status === 'done' && result.available && (
          <div>
            <p className="font-medium text-forest">Available from {formatWhen(result.startAt)} to {formatWhen(result.endAt)}</p>
            <PriceBreakdown result={result} />
            <p className="mt-2 text-xs text-sage">
              Prices are calculated from the listing. Every started 24-hour period counts as a day.
              This check can change until the owner approves a request.
            </p>
          </div>
        )}

        {check.status === 'done' && !result.available && (
          <div>
            <p className="font-medium text-warn">Not available for these times</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sage">
              {result.reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
            {result.conflicts.length > 0 && (
              <p className="mt-1 text-xs text-sage">
                Clashes with: {result.conflicts.map((c) => `${formatWhen(c.startAt)} – ${formatWhen(c.endAt)}`).join('; ')}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="border-t border-line pt-4">
        {auth.status !== 'authenticated' ? (
          <div>
            <Link to="/login" state={{ from: { pathname: location.pathname, search: `?${searchParams}` } }}
              className="block w-full rounded bg-forest px-4 py-2.5 text-center font-medium text-on-primary hover:bg-forest-dark">
              Log in to request a booking
            </Link>
            <p className="mt-2 text-xs text-sage">
              Anyone can browse and check dates. Sending a request needs a renter account.{' '}
              <Link to="/register" state={{ from: { pathname: location.pathname, search: `?${searchParams}` } }} className="underline underline-offset-2">Create one</Link>.
            </p>
          </div>
        ) : !isRenter ? (
          <p className="text-sm text-sage">Booking requests are sent from renter accounts.</p>
        ) : (
          <div>
            <label htmlFor="renter-note" className="block text-sm font-medium">Message to the owner (optional)</label>
            <textarea id="renter-note" rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)}
              placeholder="What you'll use it for, preferred pickup time…" className={`${inputClass} border-line text-sm`} />
            <button type="button" onClick={sendRequest}
              disabled={sending || !(check.status === 'done' && result.available)}
              aria-describedby="request-hint"
              className="mt-3 min-h-11 w-full rounded bg-forest px-4 py-2.5 font-medium text-on-primary hover:bg-forest-dark disabled:cursor-not-allowed disabled:opacity-50">
              {sending ? 'Sending request…' : 'Request booking'}
            </button>
            <p id="request-hint" className="mt-2 text-xs text-sage">
              {check.status === 'done' && result.available
                ? 'Nothing is charged through EquipShare. The owner approves or declines your request.'
                : 'Check availability for your times first.'}
            </p>
            {sendError && <p role="alert" className="mt-2 text-sm text-danger">{sendError}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
