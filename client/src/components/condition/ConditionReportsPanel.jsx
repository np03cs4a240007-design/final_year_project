// Before-and-after condition records on the booking page, side by side for each party.
// Missing reports are shown as missing; nothing is filled in on anyone's behalf.
import { Link } from 'react-router-dom';
import { formatDateTime } from '../../utils/format.js';
import { PARTY_LABELS, STAGE_PHRASES, STAGE_TITLES } from '../../utils/condition.js';
import ConditionReportCard from './ConditionReportCard.jsx';

const STAGES = ['pickup', 'return'];

function Missing({ condition, stage, party }) {
  const state = condition.stages[stage];
  const isViewer = condition.viewerRole === party;
  const link = `/bookings/${condition.bookingId}/condition/${stage}`;
  let detail;
  if (state.window.open) detail = state.window.closesAt ? `Can still be added until ${formatDateTime(state.window.closesAt)}.` : 'Can be added now.';
  else if (state.handoverVerifiedAt || ['returned', 'completed', 'cancelled', 'expired', 'rejected'].includes(condition.bookingStatus)) detail = 'No report was recorded.';
  else detail = state.window.reason;

  return (
    <div className="border border-dashed border-line p-3 text-sm">
      <p className="font-medium text-sage">Missing: not recorded</p>
      <p className="mt-0.5 text-xs text-sage">{detail}</p>
      {isViewer && state.canSubmit && (
        <Link to={link} className="mt-2 inline-block rounded border border-forest px-3 py-1 font-medium text-forest hover:bg-forest-tint">
          Record condition {STAGE_PHRASES[stage]}
        </Link>
      )}
    </div>
  );
}

export default function ConditionReportsPanel({ condition, status, error, onRetry }) {
  if (status === 'loading' && !condition) return <p role="status" className="text-sm text-sage">Loading condition reports…</p>;
  if (error && !condition) {
    return (
      <div role="alert" className="text-sm">
        <p className="text-danger">Condition reports could not be loaded. {error.message}</p>
        <button type="button" onClick={onRetry} className="mt-1 font-medium text-forest underline underline-offset-4">Try again</button>
      </div>
    );
  }
  if (!condition) return null;

  return (
    <section aria-labelledby="condition-heading">
      <h2 id="condition-heading" className="font-semibold">Condition before and after</h2>
      <p className="mt-1 border-l-2 border-line pl-2 text-xs text-sage">{condition.disclaimer}</p>

      {/* Column headings for wide screens; each cell repeats its stage for narrow ones. */}
      <div className="mt-3 hidden grid-cols-2 gap-4 text-xs font-medium uppercase tracking-wide text-sage sm:grid" aria-hidden="true">
        {STAGES.map((stage) => <p key={stage}>{STAGE_TITLES[stage]}</p>)}
      </div>

      {['owner', 'renter'].map((party) => (
        <div key={party} className="mt-3 border-t border-line pt-3">
          <h3 className="text-sm font-semibold">{PARTY_LABELS[party]}{condition.viewerRole === party ? ' (you)' : ''}</h3>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            {STAGES.map((stage) => {
              const report = condition.stages[stage].reports[party];
              const mineEditable = condition.viewerRole === party && condition.stages[stage].canAmend;
              return (
                <div key={stage}>
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-sage sm:hidden">{STAGE_TITLES[stage]}</p>
                  {report ? (
                    <>
                      <ConditionReportCard report={report} stage={stage} />
                      {mineEditable && (
                        <Link to={`/bookings/${condition.bookingId}/condition/${stage}`} className="mt-2 inline-block text-sm text-forest underline underline-offset-2">
                          Add a correction
                        </Link>
                      )}
                    </>
                  ) : (
                    <Missing condition={condition} stage={stage} party={party} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
