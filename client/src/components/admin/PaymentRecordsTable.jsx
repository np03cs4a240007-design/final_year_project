// Payment and deposit records as a table: what was recorded, the latest refund attempt and
// any dispute or open claim. Shared by the payment records and disputes pages.
import { Link } from 'react-router-dom';
import { formatDateTime, formatNPR } from '../../utils/format.js';
import { CLAIM_REASON_LABELS, COMPONENT_LABELS, REFUND_STATUS_LABELS, paymentStatusLabel } from '../../utils/payment.js';
import { Tag } from './AdminList.jsx';
import DataTable from './DataTable.jsx';

const STATUS_TONE = { failed: 'danger', refund_failed: 'danger', under_review: 'warn', refund_pending: 'warn', pending: 'warn' };
const REFUND_TONE = { failed: 'danger', pending: 'warn', succeeded: 'ok' };

const COLUMNS = [
  {
    key: 'record', header: 'Record', primary: true,
    render: (r) => (
      <>
        <span className="font-medium">{COMPONENT_LABELS[r.component]}</span> · {formatNPR(r.amount)}
        <span className="block text-xs text-sage">
          <Link to={`/bookings/${r.booking.id}`} className="font-mono underline">{r.booking.reference}</Link> · {r.booking.equipmentTitle}
        </span>
      </>
    ),
  },
  {
    key: 'status', header: 'Recorded status',
    render: (r) => (
      <>
        <span className="flex flex-wrap gap-1">
          <Tag tone={STATUS_TONE[r.status]}>{paymentStatusLabel(r.component, r.status)}</Tag>
          {r.recordingMode === 'simulated' && <Tag tone="warn">Simulated</Tag>}
          {r.recordingMode === 'manual' && <Tag>Manual record</Tag>}
        </span>
        {Number(r.retainedAmount) > 0 && <span className="block text-xs text-sage">{formatNPR(r.retainedAmount)} kept</span>}
      </>
    ),
  },
  {
    key: 'refund', header: 'Refund',
    render: (r) => (r.refund ? (
      <>
        <Tag tone={REFUND_TONE[r.refund.status]}>{REFUND_STATUS_LABELS[r.refund.status]}</Tag>
        <span className="block text-xs text-sage">
          {r.refund.mode === 'simulated' ? 'Simulated test transaction' : 'Recorded by the owner; no provider confirmation'}
          {r.refund.attempts > 1 && ` · attempt ${r.refund.attempts}`}
        </span>
      </>
    ) : r.component === 'rental_fee' && r.status === 'refunded' ? (
      // Fee refunds have no separate attempts: the owner records the outcome directly.
      <span className="text-xs text-sage">Recorded by the owner; no provider confirmation</span>
    ) : <span className="text-sage">None</span>),
  },
  {
    key: 'dispute', header: 'Dispute or claim',
    render: (r) => {
      const disputed = r.renterAcknowledgement === 'disputed';
      const decided = r.renterAcknowledgement === 'dispute_resolved';
      if (!disputed && !decided && !r.openClaim) return <span className="text-sage">None</span>;
      return (
        <span className="flex flex-col items-start gap-1">
          {disputed && <Tag tone="danger">Disputed by the renter</Tag>}
          {decided && <Tag>Dispute decided</Tag>}
          {r.openClaim && <Tag tone="warn">Claim open: {CLAIM_REASON_LABELS[r.openClaim.reason]}</Tag>}
          {r.openClaim?.proposedDeduction != null && (
            <span className="text-xs text-sage">Owner proposes keeping {formatNPR(r.openClaim.proposedDeduction)}</span>
          )}
        </span>
      );
    },
  },
  { key: 'updated', header: 'Updated', render: (r) => <span className="text-xs">{formatDateTime(r.updatedAt)}</span> },
];

export default function PaymentRecordsTable({ caption, records }) {
  return <DataTable caption={caption} columns={COLUMNS} rows={records} />;
}
