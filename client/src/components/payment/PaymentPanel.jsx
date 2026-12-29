// Payment summary for a booking: the agreed rental fee and deposit, their record status,
// the actions this viewer may take, and the full history. Every record is labelled as a
// manual record or a simulation; nothing here suggests EquipShare moved money.
import { useState } from 'react';
import { getPayments } from '../../api/payments.js';
import { useAsync } from '../../hooks/useAsync.js';
import { formatWhen } from '../../utils/booking.js';
import { formatNPR } from '../../utils/format.js';
import {
  ACKNOWLEDGEMENT_LABELS, ACTION_LABELS, ACTOR_LABELS, CLAIM_REASON_LABELS, CLAIM_STATUS_LABELS, COMPONENT_LABELS,
  HISTORY_ACTION_LABELS, METHOD_LABELS, REFUND_STATUS_LABELS, needsAttention, paymentStatusLabel,
} from '../../utils/payment.js';
import FormMessage from '../FormMessage.jsx';
import PaymentActionDialog from './PaymentActionDialog.jsx';

function ModeTag({ mode }) {
  if (!mode) return null;
  return (
    <span className={`ml-1 inline-block border px-1 text-[11px] uppercase tracking-wide ${mode === 'simulated' ? 'border-warn text-warn' : 'border-line text-sage'}`}>
      {mode === 'simulated' ? 'Simulated' : 'Manual record'}
    </span>
  );
}

// Deposit release status: the inspection, why it cannot be released yet, claims and their
// authorised outcome, and every refund attempt (simulated ones labelled as test data).
function DepositWorkflow({ record }) {
  if (!record.claims) return null;
  return (
    <div className="mt-2 space-y-2 text-xs">
      {['held', 'refund_failed'].includes(record.status) && (
        <p className={record.releaseBlocker ? 'text-sage' : 'text-forest'}>
          {record.releaseBlocker ? `Not releasable yet: ${record.releaseBlocker.message}` : `Ready to release: ${formatNPR(record.refundableAmount)} to refund.`}
        </p>
      )}
      <p className="text-sage">
        Owner inspection after return: {record.inspection ? `recorded ${formatWhen(record.inspection.at)} (${record.inspection.grade})` : 'not recorded yet'}
        {Number(record.agreedDeduction) > 0 && ` · authorised deduction ${formatNPR(record.agreedDeduction)}`}
      </p>
      {record.claims.map((claim) => (
        <div key={claim.id} className={`border-l-2 pl-2 ${claim.status === 'open' ? 'border-warn' : 'border-line'}`}>
          <p className="font-medium text-ink">
            {CLAIM_REASON_LABELS[claim.reason]} claim · {CLAIM_STATUS_LABELS[claim.status]}
            <span className="font-normal text-sage"> · opened by the {ACTOR_LABELS[claim.openedBy]} {formatWhen(claim.createdAt)}</span>
          </p>
          <p className="text-sage">{claim.description}</p>
          {claim.proposedDeduction && claim.status === 'open' && (
            <p>Owner proposes keeping {formatNPR(claim.proposedDeduction)}: “{claim.proposalNote}”. Waiting for the renter to accept, or for an administrator.</p>
          )}
          {claim.status !== 'open' && (
            <p>{claim.deduction !== null ? `Amount kept: ${formatNPR(claim.deduction)}` : 'Nothing kept'}{claim.resolutionNote ? ` · “${claim.resolutionNote}”` : ''}</p>
          )}
        </div>
      ))}
      {record.refunds.length > 0 && (
        <ul className="space-y-1">
          {record.refunds.map((refund) => (
            <li key={refund.id} className={refund.status === 'failed' ? 'text-danger' : 'text-ink'}>
              Refund {formatNPR(refund.amount)}{Number(refund.deduction) > 0 && ` (after keeping ${formatNPR(refund.deduction)})`}: {REFUND_STATUS_LABELS[refund.status]}
              <ModeTag mode={refund.mode} />
              {refund.mode === 'simulated' && <span className="ml-1 text-warn">test data, no money moved</span>}
              <span className="text-sage">
                {' '}· started {formatWhen(refund.initiatedAt)}{refund.completedAt && ` · ${refund.status} ${formatWhen(refund.completedAt)}`}
                {refund.reference && ` · ref ${refund.reference}`}{refund.method && ` · ${METHOD_LABELS[refund.method]}`}
              </span>
              {refund.failureReason && <span> · reason: {refund.failureReason}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RecordRow({ record, ledger, onAction }) {
  const attention = needsAttention(record, ledger.viewerRole);
  const details = [
    record.method && METHOD_LABELS[record.method],
    record.methodDetail,
    record.reference && `ref ${record.reference}`,
    record.settledAt && `recorded ${formatWhen(record.settledAt)}`,
  ].filter(Boolean).join(' · ');

  return (
    <div className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="font-medium">{COMPONENT_LABELS[record.component]}</p>
          <p className={`text-sm ${attention ? 'font-medium text-warn' : record.status === 'cancelled' ? 'text-sage' : 'text-ink'}`}>
            {paymentStatusLabel(record.component, record.status)}
            <ModeTag mode={record.recordingMode} />
          </p>
        </div>
        <p className="font-semibold tabular-nums">{formatNPR(record.amount)}</p>
      </div>
      {details && <p className="mt-0.5 text-xs text-sage">{details}</p>}
      {record.component === 'security_deposit' && record.returnedAmount !== null && (
        <p className="mt-0.5 text-xs text-sage">
          Returned {formatNPR(record.returnedAmount)}{record.retainedAmount ? ` · kept ${formatNPR(record.retainedAmount)}` : ''}
        </p>
      )}
      {record.renterAcknowledgement !== 'not_required' && (
        <p className={`mt-0.5 text-xs ${record.renterAcknowledgement === 'disputed' ? 'font-medium text-danger' : 'text-sage'}`}>
          {ACKNOWLEDGEMENT_LABELS[record.renterAcknowledgement]}
        </p>
      )}
      {record.component === 'security_deposit' && <DepositWorkflow record={record} />}
      {record.allowedActions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {record.allowedActions.map((action) => (
            <button
              key={action}
              type="button"
              onClick={() => onAction(action, record)}
              className={['dispute', 'cancel', 'mark_failed', 'open_claim'].includes(action)
                ? 'rounded border border-line px-3 py-1 text-sm font-medium text-danger hover:border-danger'
                : 'rounded border border-forest px-3 py-1 text-sm font-medium text-forest hover:bg-forest-tint'}
            >
              {ACTION_LABELS[action]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// onBookingStatus(status) is told the booking status after each change (settling the last
// record of a returned booking completes it).
export default function PaymentPanel({ bookingId, bookingStatus, onBookingStatus }) {
  const { status, data: ledger, error, reload, setData } = useAsync((signal) => getPayments(bookingId, { signal }), [bookingId, bookingStatus]);
  const [dialog, setDialog] = useState(null);
  const [message, setMessage] = useState(null);

  if (status === 'loading' && !ledger) return <p role="status" className="text-sm text-sage">Loading payment records…</p>;
  if (error && !ledger) {
    return (
      <div role="alert" className="text-sm">
        <p className="text-danger">Payment records could not be loaded. {error.message}</p>
        <button type="button" onClick={reload} className="mt-1 font-medium text-forest underline underline-offset-4">Try again</button>
      </div>
    );
  }

  const records = [ledger.rentalFee, ledger.deposit].filter(Boolean);

  function handleDone(updated, action) {
    setDialog(null);
    if (updated) {
      setData(updated);
      setMessage({ tone: 'success', text: `${ACTION_LABELS[action]}: saved.` });
      onBookingStatus?.(updated.bookingStatus);
    } else {
      reload();
    }
  }

  return (
    <section aria-labelledby="payments-heading">
      <h2 id="payments-heading" className="font-semibold">Payment and deposit</h2>
      <p className="mt-1 border-l-2 border-line pl-2 text-xs text-sage">
        {ledger.notice} The owner records what was paid or returned in person, by bank transfer or by wallet.
        {ledger.viewerRole === 'renter' && ' You can confirm or dispute refunds and deposit outcomes.'}
      </p>
      <div className="mt-2"><FormMessage tone={message?.tone}>{message?.text}</FormMessage></div>

      {records.length === 0 ? (
        <p className="mt-2 text-sm text-sage">
          {ledger.bookingStatus === 'pending'
            ? 'Payment records are created when the owner approves this request.'
            : 'No payment was due for this booking.'}
        </p>
      ) : (
        <div className="mt-2 divide-y divide-line border-y border-line">
          {records.map((record) => (
            <RecordRow key={record.id} record={record} ledger={ledger} onAction={(action, target) => setDialog({ action, record: target })} />
          ))}
          <div className="flex justify-between py-2 text-sm font-semibold">
            <span>Total, including deposit</span>
            <span className="tabular-nums">{formatNPR(ledger.totals.totalDue)}</span>
          </div>
        </div>
      )}

      {ledger.history.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-forest">Payment history ({ledger.history.length})</summary>
          <ol className="mt-2 space-y-2">
            {ledger.history.map((entry, index) => (
              <li key={index} className="border-l-2 border-line pl-3">
                <p>
                  <span className="font-medium">{COMPONENT_LABELS[entry.component]}:</span> {HISTORY_ACTION_LABELS[entry.action] ?? entry.action}
                  {entry.by !== 'system' && <span className="text-sage"> by the {ACTOR_LABELS[entry.by]}</span>}
                  <ModeTag mode={entry.recordingMode} />
                </p>
                <p className="text-xs text-sage">
                  {formatWhen(entry.at)}
                  {entry.amount && ` · ${formatNPR(entry.amount)}`}
                  {entry.retainedAmount && ` · kept ${formatNPR(entry.retainedAmount)}`}
                  {entry.method && ` · ${METHOD_LABELS[entry.method]}`}
                  {entry.methodDetail && ` (${entry.methodDetail})`}
                  {entry.reference && ` · ref ${entry.reference}`}
                </p>
                {entry.note && <p className="text-xs">“{entry.note}”</p>}
              </li>
            ))}
          </ol>
        </details>
      )}

      {dialog && (
        <PaymentActionDialog
          action={dialog.action}
          record={dialog.record}
          ledger={ledger}
          onDone={handleDone}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}
