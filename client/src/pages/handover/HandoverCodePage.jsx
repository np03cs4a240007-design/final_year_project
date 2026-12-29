// Renter's handover code: a QR code plus a short manual code for the booking's next step,
// which the owner scans to confirm pickup or return. The server decides the step and the
// expiry; this page draws the QR code on the device and watches the booking so the renter
// sees the owner's confirmation (with the server's timestamp) as soon as it is recorded.
import QRCode from 'qrcode';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getBooking } from '../../api/bookings.js';
import { getConditionReports } from '../../api/condition.js';
import { openHandoverCode } from '../../api/handovers.js';
import ConditionPrompt from '../../components/condition/ConditionPrompt.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { BOOKING_STATUS_LABELS } from '../../utils/booking.js';
import { METHOD_LABELS, STAGE_LABELS, formatEventTime } from '../../utils/handover.js';

const POLL_MS = 3000;

function countdown(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function HandoverCodePage() {
  const { id } = useParams();
  const { data: booking, error: bookingError, setData: setBooking } = useAsync((signal) => getBooking(id, { signal }), [id]);
  // The renter's own condition report for this step (refreshed once the step is recorded).
  const { data: condition, reload: reloadCondition } = useAsync((signal) => getConditionReports(id, { signal }), [id]);
  const [code, setCode] = useState(null); // { ...handoverCode, qrImage, localExpiry }
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [recorded, setRecorded] = useState(null);
  const requested = useRef(false);

  const open = useCallback(async () => {
    setOpening(true);
    setOpenError(null);
    try {
      const fresh = await openHandoverCode(id);
      const qrImage = await QRCode.toDataURL(fresh.qrPayload, {
        errorCorrectionLevel: 'M', margin: 2, width: 640, color: { dark: '#252925', light: '#FFFFFF' },
      });
      // Count down from when the code arrived (validForSeconds), so a wrong phone clock
      // does not make it look valid for longer or shorter than it is.
      setCode({ ...fresh, qrImage, localExpiry: Date.now() + fresh.validForSeconds * 1000 });
    } catch (error) {
      setCode(null);
      setOpenError(error);
    } finally {
      setOpening(false);
    }
  }, [id]);

  // One code per visit (the ref also stops React's development double-run from opening two).
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    open();
  }, [open]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Watch the booking until the owner's confirmation for this step appears.
  useEffect(() => {
    if (!code || recorded) return undefined;
    const timer = setInterval(async () => {
      try {
        const latest = await getBooking(id);
        setBooking(latest);
        const event = latest.handover?.[code.stage];
        if (event) {
          setRecorded({ event, status: latest.status });
          reloadCondition();
        }
      } catch {
        // Temporary network problems: keep showing the code and try again on the next tick.
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [code, recorded, id, setBooking, reloadCondition]);

  const remaining = code ? code.localExpiry - now : 0;
  const expired = code && remaining <= 0;
  const title = booking ? booking.equipment.title : 'Booking';

  return (
    <div className="mx-auto max-w-md">
      <Link to={`/bookings/${id}`} className="text-sm text-sage hover:text-ink">← Back to booking</Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">
        {code ? `${STAGE_LABELS[code.stage]} code` : 'Handover code'}
      </h1>
      <p className="text-sm text-sage">
        {title}{booking && <> · <span className="font-mono">{booking.reference}</span></>}
      </p>
      {bookingError && !booking && <p role="alert" className="mt-2 text-sm text-danger">{bookingError.message}</p>}

      <div className="mt-6" aria-live="polite">
        {recorded ? (
          <section role="status" className="rounded border border-forest bg-forest-tint p-4">
            <h2 className="text-xl font-semibold text-forest">{STAGE_LABELS[recorded.event.stage]} confirmed</h2>
            <p className="mt-2 text-sm">The owner confirmed it at <span className="font-medium">{formatEventTime(recorded.event)}</span> ({METHOD_LABELS[recorded.event.method]}).</p>
            <p className="mt-1 text-sm">Booking status: <span className="font-medium">{BOOKING_STATUS_LABELS[recorded.status]}</span></p>
            {recorded.event.stage === 'pickup' && (
              <p className="mt-2 text-sm text-sage">When you bring the equipment back, open the booking and tap “Show return code”.</p>
            )}
            <ConditionPrompt condition={condition} stage={recorded.event.stage} className="mt-3" />
            <Link to={`/bookings/${id}`} className="mt-4 inline-block rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark">Back to booking</Link>
          </section>
        ) : opening && !code ? (
          <p role="status" className="text-sage">Opening a code…</p>
        ) : openError ? (
          <section role="alert" className="rounded border border-danger bg-danger-bg p-4">
            <h2 className="font-semibold text-danger">No code available right now</h2>
            <p className="mt-1 text-sm">{openError.message}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={open} className="rounded bg-forest px-4 py-2 text-sm font-medium text-on-primary hover:bg-forest-dark">Try again</button>
              <Link to={`/bookings/${id}`} className="rounded border border-line bg-surface px-4 py-2 text-sm font-medium hover:border-sage">Back to booking</Link>
            </div>
          </section>
        ) : code ? (
          <section aria-labelledby="code-heading">
            <h2 id="code-heading" className="sr-only">{STAGE_LABELS[code.stage]} QR code</h2>
            <p className="text-sm">
              Show this to the owner. They scan it in EquipShare to confirm the {code.stage}. It works once, only for this booking.
            </p>
            <ConditionPrompt condition={condition} stage={code.stage} className="mt-3" />
            {/* Always white, also in the dark theme: QR codes scan most reliably as dark on light. */}
            <div className={`mt-4 rounded border border-line bg-white p-3 ${expired ? 'opacity-20' : ''}`}>
              <img src={code.qrImage} alt={`QR code for the ${code.stage} of booking ${code.reference}. If it cannot be scanned, use the manual code below.`}
                className="mx-auto aspect-square w-full max-w-xs [image-rendering:pixelated]" />
            </div>
            <p className="mt-4 text-center text-sm text-sage">Manual code</p>
            <p className="text-center font-mono text-3xl font-semibold tracking-[0.2em]" aria-label={`Manual code ${code.manualCode.split('').join(' ')}`}>
              {code.manualCode}
            </p>
            {expired ? (
              <div role="alert" className="mt-4 border-l-4 border-warn bg-warn-bg px-3 py-2 text-sm text-warn">
                This code has expired. Open a new one when the owner is ready to scan.
              </div>
            ) : (
              <p className="mt-4 text-center text-sm text-sage">
                Valid for <span className="font-medium tabular-nums text-ink">{countdown(remaining)}</span> · waiting for the owner to scan…
              </p>
            )}
            <div className="mt-4 text-center">
              <button type="button" onClick={open} disabled={opening}
                className={`rounded px-4 py-2 font-medium disabled:opacity-50 ${expired ? 'bg-forest text-on-primary hover:bg-forest-dark' : 'border border-line hover:border-sage'}`}>
                {opening ? 'Opening…' : 'Show a new code'}
              </button>
              <p className="mt-2 text-xs text-sage">A new code replaces this one. Don’t send screenshots: the owner must scan it in person.</p>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
