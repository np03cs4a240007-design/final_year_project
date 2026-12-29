// Pickup and return on the booking page: what the server has recorded (with its timestamps)
// and the viewer's next step. The renter shows a code; the listing owner scans it.
import { Link } from 'react-router-dom';
import { formatWhen } from '../../utils/booking.js';
import { METHOD_LABELS, STAGE_LABELS, formatEventTime, lateness } from '../../utils/handover.js';
import ConditionPrompt from '../condition/ConditionPrompt.jsx';

const SHOWN_FOR = new Set(['approved', 'active', 'returned', 'completed']);
const OUTSTANDING_LABELS = { rental_fee: 'the rental fee is recorded as paid', security_deposit: 'the deposit outcome is recorded' };

function Step({ label, event, pending }) {
  const late = event && lateness(event);
  return (
    <li className="relative">
      <span aria-hidden="true" className={`absolute -left-[1.3rem] top-1.5 h-2 w-2 rounded-full ${event ? 'bg-forest' : 'border border-sage bg-paper'}`} />
      <p className="font-medium">{label}{event ? ' · recorded' : ''}</p>
      {event ? (
        <>
          <p className="text-sm">{formatEventTime(event)}</p>
          <p className="text-xs text-sage">{METHOD_LABELS[event.method]}, confirmed by the owner</p>
          {late && <p className="text-xs font-medium text-warn">Returned {late}</p>}
        </>
      ) : (
        <p className="text-sm text-sage">{pending}</p>
      )}
    </li>
  );
}

// `condition` (optional) is the booking's condition-report data, used to prompt for the
// viewer's own before-pickup / after-return report next to the handover step.
export default function HandoverPanel({ booking, condition }) {
  const { handover } = booking;
  if (!handover || !SHOWN_FOR.has(booking.status)) return null;
  const { nextStage, ready, blocker, yourPart } = handover;
  const stageWord = nextStage ? STAGE_LABELS[nextStage].toLowerCase() : null;

  return (
    <section aria-labelledby="handover-heading">
      <h2 id="handover-heading" className="font-semibold">Pickup and return</h2>
      <p className="mt-1 text-xs text-sage">
        Verified in person: the renter shows a QR code from their account and the owner scans it. Times are recorded by the server.
      </p>

      <ol className="mt-3 space-y-3 border-l border-line pl-4">
        <Step label="Pickup" event={handover.pickup}
          pending={`Agreed for ${formatWhen(booking.startAt)}. Can be verified from ${formatWhen(handover.pickupWindow.opensAt)}.`} />
        <Step label="Return" event={handover.return} pending={`Agreed by ${formatWhen(booking.endAt)}.`} />
      </ol>

      {nextStage && yourPart && (
        <div className="mt-4">
          <ConditionPrompt condition={condition} stage={nextStage} className="mb-3" />
          {ready ? (
            yourPart === 'show_code' ? (
              <Link to={`/bookings/${booking.id}/handover`} className="inline-block rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark">
                Show {stageWord} code
              </Link>
            ) : (
              <Link to={`/scan?booking=${booking.id}`} className="inline-block rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark">
                Scan {stageWord} code
              </Link>
            )
          ) : (
            blocker && <p className="border-l-4 border-warn bg-warn-bg px-3 py-2 text-sm text-warn">{blocker.message}</p>
          )}
          {ready && (
            <p className="mt-2 text-xs text-sage">
              {yourPart === 'show_code'
                ? 'Open it when you meet the owner. It is valid for a few minutes and works once.'
                : 'Ask the renter to open their code, then scan it. You can also type their manual code.'}
            </p>
          )}
        </div>
      )}
      {nextStage && !yourPart && blocker && <p className="mt-3 text-sm text-sage">{blocker.message}</p>}

      {booking.status === 'returned' && handover.outstandingForCompletion.length > 0 && (
        <p className="mt-3 text-sm">
          The booking completes once {handover.outstandingForCompletion.map((item) => OUTSTANDING_LABELS[item]).join(' and ')} (see Payment and deposit).
        </p>
      )}
      {handover.rejectedAttempts > 0 && (
        <p className="mt-3 text-xs text-sage">
          {handover.rejectedAttempts} refused handover attempt{handover.rejectedAttempts === 1 ? ' was' : 's were'} logged for this booking (expired, repeated or wrong codes).
        </p>
      )}
    </section>
  );
}
