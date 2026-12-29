// A one-line status of the viewer's own condition report for a stage, with a link to
// record it while that is allowed. Used inside the QR pickup and return screens.
import { Link } from 'react-router-dom';
import { formatDateTime } from '../../utils/format.js';
import { STAGE_PHRASES } from '../../utils/condition.js';

export default function ConditionPrompt({ condition, stage, className = '' }) {
  if (!condition) return null;
  const role = condition.viewerRole;
  if (role !== 'renter' && role !== 'owner') return null;
  const state = condition.stages[stage];
  const mine = state.reports[role];
  const phrase = STAGE_PHRASES[stage];
  const link = `/bookings/${condition.bookingId}/condition/${stage}`;

  if (mine) {
    return (
      <p className={`text-sm ${className}`}>
        Your condition report {phrase}: <span className="font-medium">recorded {formatDateTime(mine.submittedAt)}</span>.{' '}
        <Link to={link} className="text-forest underline underline-offset-2">View{state.canAmend ? ' or correct' : ''}</Link>
      </p>
    );
  }
  if (state.canSubmit) {
    return (
      <div className={`border-l-4 border-warn bg-warn-bg px-3 py-2 text-sm ${className}`}>
        <p className="text-warn">
          Your condition report {phrase} is <span className="font-semibold">missing</span>.
          {stage === 'pickup' ? ' Photograph the equipment before it changes hands.' : ' Photograph the equipment as it is returned.'}
        </p>
        <Link to={link} className="mt-1 inline-block font-medium text-forest underline underline-offset-2">Record condition {phrase}</Link>
      </div>
    );
  }
  return <p className={`text-sm text-sage ${className}`}>Your condition report {phrase}: not recorded. {state.window.reason}</p>;
}
