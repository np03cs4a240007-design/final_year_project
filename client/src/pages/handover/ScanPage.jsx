// Owner's handover scanner. Scan the renter's QR code (or type their manual code), check
// which booking and step it is for, then confirm. The server verifies everything again on
// confirmation and records the time with its own clock; this page only displays it.
//
// /scan?booking=ID   scanning for one booking: a code for any other booking is refused.
// /scan#t=TOKEN      opened from a phone's own camera app (the QR code is a link). The token
//                    is removed from the address bar straight away.
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { getBooking, listOwnerBookings } from '../../api/bookings.js';
import { getConditionReports } from '../../api/condition.js';
import { confirmHandover, previewHandover } from '../../api/handovers.js';
import ConditionPrompt from '../../components/condition/ConditionPrompt.jsx';
import { inputClass } from '../../components/form/TextField.jsx';
import QrScanner from '../../components/handover/QrScanner.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { BOOKING_STATUS_LABELS, formatWhen } from '../../utils/booking.js';
import {
  METHOD_LABELS, STAGE_LABELS, describeHandoverError, formatEventTime, lateness, tokenFromScan,
} from '../../utils/handover.js';

const OUTSTANDING_LABELS = { rental_fee: 'the rental fee payment', security_deposit: 'the deposit outcome' };

// The owner's own condition report for this booking and step (recorded, or missing with a link).
function OwnConditionStatus({ bookingId, stage, className }) {
  const { data } = useAsync((signal) => getConditionReports(bookingId, { signal }), [bookingId, stage]);
  return <ConditionPrompt condition={data} stage={stage} className={className} />;
}

function ManualCodeForm({ expectedBookingId, onSubmit, busy }) {
  const ids = { booking: useId(), code: useId() };
  const [bookingId, setBookingId] = useState(expectedBookingId ? String(expectedBookingId) : '');
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  // Without a booking in the address, offer the owner's bookings that are due a handover.
  const { data } = useAsync((signal) => (expectedBookingId ? Promise.resolve(null) : listOwnerBookings({ signal })), [expectedBookingId]);
  const candidates = (data?.items ?? []).filter((b) => b.status === 'approved' || b.status === 'active');

  function submit(event) {
    event.preventDefault();
    if (!bookingId) return setError('Choose the booking.');
    if (!/^[A-Za-z0-9]{4}[\s-]?[A-Za-z0-9]{4}$/.test(code.trim())) return setError('Enter the 8-character code shown under the renter’s QR code, e.g. K7QM-2PXW.');
    setError(null);
    return onSubmit({ bookingId: Number(bookingId), code: code.trim() });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3 text-sm">
      {!expectedBookingId && (
        <div>
          <label htmlFor={ids.booking} className="block font-medium">Booking</label>
          <select id={ids.booking} value={bookingId} onChange={(e) => setBookingId(e.target.value)} className={`${inputClass} border-line`}>
            <option value="">{candidates.length ? 'Choose a booking' : 'No bookings are due a pickup or return'}</option>
            {candidates.map((b) => (
              <option key={b.id} value={b.id}>
                {b.reference} · {b.equipment.title} · {b.renter.fullName} · {b.status === 'approved' ? 'pickup' : 'return'}
              </option>
            ))}
          </select>
        </div>
      )}
      <div>
        <label htmlFor={ids.code} className="block font-medium">Code from the renter’s screen</label>
        <input id={ids.code} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck="false"
          maxLength={9} placeholder="K7QM-2PXW" aria-invalid={error ? 'true' : undefined} aria-describedby={error ? `${ids.code}-error` : undefined}
          className={`${inputClass} border-line font-mono text-lg tracking-widest`} />
        {error && <p id={`${ids.code}-error`} className="mt-1 text-danger">{error}</p>}
      </div>
      <button type="submit" disabled={busy} className="rounded border border-forest px-4 py-2 font-medium text-forest hover:bg-forest-tint disabled:opacity-50">
        Check code
      </button>
    </form>
  );
}

function PreviewCard({ preview, busy, onConfirm, onCancel }) {
  const { booking, stage } = preview;
  return (
    <section aria-labelledby="preview-heading" className="rounded border border-forest bg-surface p-4">
      <p className="text-sm text-sage">Valid code · {METHOD_LABELS[preview.method]}</p>
      <h2 id="preview-heading" className="mt-1 text-xl font-semibold">{STAGE_LABELS[stage]} of {booking.equipment.title}</h2>
      <dl className="mt-3 space-y-1 text-sm">
        <div><dt className="inline text-sage">Booking </dt><dd className="inline font-mono">{booking.reference}</dd></div>
        <div><dt className="inline text-sage">Renter </dt><dd className="inline">{booking.renter.fullName}</dd></div>
        <div>
          <dt className="inline text-sage">{stage === 'pickup' ? 'Agreed pickup ' : 'Agreed return '}</dt>
          <dd className="inline">{formatWhen(stage === 'pickup' ? booking.startAt : booking.endAt)}</dd>
        </div>
        <div><dt className="inline text-sage">Code valid until </dt><dd className="inline">{formatWhen(preview.expiresAt)}</dd></div>
      </dl>
      {stage === 'pickup' && <OwnConditionStatus bookingId={booking.id} stage="pickup" className="mt-3" />}
      <p className="mt-3 border-l-2 border-line pl-2 text-xs text-sage">
        Confirm only while the equipment is being {stage === 'pickup' ? 'handed to the renter' : 'handed back to you'} now.
        The time is taken from the EquipShare server, not this device.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={onConfirm} disabled={busy} className="rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark disabled:opacity-50">
          {busy ? 'Recording…' : `Confirm ${stage}`}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="rounded border border-line px-4 py-2 font-medium hover:border-sage">Cancel</button>
      </div>
    </section>
  );
}

function DoneCard({ result, onAgain }) {
  const { handover, booking, completed } = result;
  const late = lateness(handover);
  const outstanding = booking.handover?.outstandingForCompletion ?? [];
  return (
    <section aria-labelledby="done-heading" role="status" className="rounded border border-forest bg-forest-tint p-4">
      <h2 id="done-heading" className="text-xl font-semibold text-forest">{STAGE_LABELS[handover.stage]} recorded</h2>
      <p className="mt-1">{booking.equipment.title} · <span className="font-mono text-sm">{booking.reference}</span></p>
      <dl className="mt-3 space-y-1 text-sm">
        <div><dt className="inline text-sage">Recorded at </dt><dd className="inline font-medium">{formatEventTime(handover)}</dd></div>
        <div><dt className="inline text-sage">How </dt><dd className="inline">{METHOD_LABELS[handover.method]}</dd></div>
        <div><dt className="inline text-sage">Booking status </dt><dd className="inline font-medium">{BOOKING_STATUS_LABELS[booking.status]}</dd></div>
      </dl>
      {late && <p className="mt-2 text-sm text-warn">Returned {late}.</p>}
      {handover.stage === 'return' && !completed && outstanding.length > 0 && (
        <p className="mt-2 text-sm">
          The booking completes once you record {outstanding.map((item) => OUTSTANDING_LABELS[item]).join(' and ')} on the booking page.
        </p>
      )}
      {completed && <p className="mt-2 text-sm">All payment records were already settled, so the booking is now complete.</p>}
      <OwnConditionStatus bookingId={booking.id} stage={handover.stage} className="mt-3" />
      <div className="mt-4 flex flex-wrap gap-2">
        <Link to={`/bookings/${booking.id}`} className="rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark">Open booking</Link>
        <button type="button" onClick={onAgain} className="rounded border border-line bg-surface px-4 py-2 font-medium hover:border-sage">Scan another code</button>
      </div>
    </section>
  );
}

function ErrorCard({ problem, bookingId, onAgain }) {
  const info = problem.tone === 'info';
  return (
    <section role="alert" className={`rounded border p-4 ${info ? 'border-forest bg-forest-tint' : 'border-danger bg-danger-bg'}`}>
      <h2 className={`text-lg font-semibold ${info ? 'text-forest' : 'text-danger'}`}>{problem.title}</h2>
      <p className="mt-1 text-sm">{problem.message}</p>
      {problem.event && (
        <p className="mt-1 text-sm">
          {STAGE_LABELS[problem.event.stage]} recorded at <span className="font-medium">{formatEventTime(problem.event)}</span>.
        </p>
      )}
      {problem.hint && <p className="mt-1 text-sm text-sage">{problem.hint}</p>}
      <p className="mt-1 text-xs text-sage">{info ? 'No second record was created.' : 'Nothing was recorded.'}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onAgain} className="rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark">Try again</button>
        {bookingId && <Link to={`/bookings/${bookingId}`} className="rounded border border-line bg-surface px-4 py-2 font-medium hover:border-sage">Open booking</Link>}
      </div>
    </section>
  );
}

export default function ScanPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const expectedBookingId = /^\d+$/.test(params.get('booking') ?? '') ? Number(params.get('booking')) : undefined;
  const [phase, setPhase] = useState({ name: 'scan' }); // scan | checking | preview | confirming | done | error
  const [showManual, setShowManual] = useState(false);
  const deepLinkHandled = useRef(false);

  const { data: expected, error: expectedError } = useAsync(
    (signal) => (expectedBookingId ? getBooking(expectedBookingId, { signal }) : Promise.resolve(null)),
    [expectedBookingId],
  );

  async function check(input) {
    setPhase({ name: 'checking' });
    try {
      const preview = await previewHandover({ ...input, ...(input.token && expectedBookingId ? { expectedBookingId } : {}) });
      setPhase({ name: 'preview', preview, input });
    } catch (error) {
      setPhase({ name: 'error', problem: describeHandoverError(error), bookingId: expectedBookingId ?? input.bookingId });
    }
  }

  async function confirm() {
    const { input, preview } = phase;
    setPhase({ ...phase, name: 'confirming' });
    try {
      const result = await confirmHandover({ ...input, ...(input.token && expectedBookingId ? { expectedBookingId } : {}) });
      setPhase({ name: 'done', result });
    } catch (error) {
      setPhase({ name: 'error', problem: describeHandoverError(error), bookingId: preview.booking.id });
    }
  }

  // A QR link opened by the phone's own camera app: take the token, then clear it from the URL.
  useEffect(() => {
    if (deepLinkHandled.current) return;
    deepLinkHandled.current = true;
    const token = /[#&]t=([A-Za-z0-9_-]+)/.exec(location.hash)?.[1];
    if (token) {
      navigate(`${location.pathname}${location.search}`, { replace: true });
      check({ token });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for the URL the page was opened with
  }, []);

  function again() {
    setPhase({ name: 'scan' });
  }

  const busy = phase.name === 'checking' || phase.name === 'confirming';

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Scan handover code</h1>
      {expectedBookingId ? (
        <p className="mt-1 text-sm text-sage">
          {expected ? <>For <span className="font-medium text-ink">{expected.equipment.title}</span> · <span className="font-mono">{expected.reference}</span>. Codes for other bookings are refused.</>
            : expectedError ? 'That booking could not be loaded. You can still scan; the server checks the code.' : 'Loading booking…'}
        </p>
      ) : (
        <p className="mt-1 text-sm text-sage">Ask the renter to open the booking on their phone and tap “Show pickup code” or “Show return code”.</p>
      )}

      <div className="mt-6" aria-live="polite">
        {phase.name === 'scan' && (
          <>
            <QrScanner onScan={(text) => check({ token: tokenFromScan(text).slice(0, 512) })} />
            <div className="mt-6 border-t border-line pt-4">
              <button type="button" aria-expanded={showManual} onClick={() => setShowManual((v) => !v)}
                className="text-sm font-medium text-forest underline underline-offset-4">
                {showManual ? 'Hide manual code entry' : 'QR code won’t scan? Enter the code by hand'}
              </button>
              {showManual && (
                <div className="mt-3">
                  <ManualCodeForm expectedBookingId={expectedBookingId} onSubmit={check} busy={busy} />
                </div>
              )}
            </div>
          </>
        )}
        {phase.name === 'checking' && <p role="status" className="text-sage">Checking the code with the server…</p>}
        {(phase.name === 'preview' || phase.name === 'confirming') && (
          <PreviewCard preview={phase.preview} busy={phase.name === 'confirming'} onConfirm={confirm} onCancel={again} />
        )}
        {phase.name === 'done' && <DoneCard result={phase.result} onAgain={again} />}
        {phase.name === 'error' && <ErrorCard problem={phase.problem} bookingId={phase.bookingId} onAgain={again} />}
      </div>

      <p className="mt-8 text-xs text-sage">
        Times are recorded by the EquipShare server and shown in Nepal time (NPT). A code works once and only
        for a few minutes; it proves the renter opened it from their own signed-in account just now.
      </p>
    </div>
  );
}
