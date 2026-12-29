// Administrators: payment and deposit records that need a decision. Open deposit claims,
// records the renter disputes, and refunds that failed or are still in progress. Decisions
// are taken on the booking page, where the full record and its history are shown.
import { listAdminPayments } from '../../api/admin.js';
import Pagination from '../../components/Pagination.jsx';
import { ListState, PageHeader, useUrlFilters } from '../../components/admin/AdminList.jsx';
import PaymentRecordsTable from '../../components/admin/PaymentRecordsTable.jsx';
import { useAsync } from '../../hooks/useAsync.js';

const QUEUES = [
  { value: 'claim_open', label: 'Open deposit claims', help: 'The owner reported damage or a missing item. Decide how much of the deposit may be kept, or wait for the renter to accept the owner’s proposal.' },
  { value: 'disputed', label: 'Disputed records', help: 'The renter says a recorded outcome is wrong. Record whether the record stands or the dispute is upheld; the record itself is not changed.' },
  { value: 'refund_failed', label: 'Failed refunds', help: 'A deposit refund was recorded as failed. The owner can start it again; administrators cannot mark it as refunded.' },
  { value: 'refund_pending', label: 'Refunds in progress', help: 'Refund started but the owner has not yet confirmed the result.' },
];

export default function AdminDisputesPage() {
  const [filters, setFilter] = useUrlFilters(['issue']);
  const issue = filters.issue || 'claim_open';
  const queue = QUEUES.find((q) => q.value === issue) ?? QUEUES[0];
  const state = useAsync((signal) => listAdminPayments({ issue: queue.value, page: filters.page }, { signal }), [queue.value, filters.page]);

  return (
    <div>
      <PageHeader title="Disputes and refunds">
        Open a booking to see its condition reports, payment history and the decisions available. Every decision needs a reason and is audit-logged.
      </PageHeader>
      <div role="tablist" aria-label="Queues" className="flex gap-1 overflow-x-auto border-b border-line">
        {QUEUES.map((q) => (
          <button key={q.value} type="button" role="tab" aria-selected={q.value === queue.value} onClick={() => setFilter('issue', q.value)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${q.value === queue.value ? 'border-forest font-medium text-forest' : 'border-transparent text-sage hover:text-ink'}`}>
            {q.label}
          </button>
        ))}
      </div>
      <p className="mt-3 max-w-3xl text-sm text-sage">{queue.help}</p>

      <ListState {...state} onRetry={state.reload} emptyText={`Nothing in “${queue.label.toLowerCase()}” right now.`}>
        <PaymentRecordsTable caption={queue.label} records={state.data?.items ?? []} />
        <div className="mt-4"><Pagination page={state.data?.page} totalPages={state.data?.totalPages} onChange={(p) => setFilter('page', p)} /></div>
      </ListState>
    </div>
  );
}
