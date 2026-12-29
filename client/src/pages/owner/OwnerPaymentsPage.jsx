// The fee and deposit records of every booking on the owner's listings, newest activity first.
// Records only: EquipShare moves no money. Outcomes are recorded on each booking's page.
import { Link } from 'react-router-dom';
import { listOwnerPayments } from '../../api/owner.js';
import Pagination from '../../components/Pagination.jsx';
import { FilterSelect, ListState, Tag, useUrlFilters } from '../../components/admin/AdminList.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import PageTitle from '../../components/ui/PageTitle.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { formatWhen } from '../../utils/booking.js';
import { formatDateTime, formatNPR } from '../../utils/format.js';
import { ACKNOWLEDGEMENT_LABELS, COMPONENT_LABELS, DEPOSIT_STATUS_LABELS, FEE_STATUS_LABELS, paymentStatusLabel } from '../../utils/payment.js';

const ATTENTION = new Set(['pending', 'failed', 'under_review', 'refund_pending', 'refund_failed']);

const COLUMNS = [
  {
    key: 'record', header: 'Record', primary: true,
    render: (r) => (
      <>
        <span className="font-medium">{COMPONENT_LABELS[r.component]}</span> · {formatNPR(r.amount)}
        <span className="block text-xs text-sage">{r.equipment.title}</span>
      </>
    ),
  },
  {
    key: 'booking', header: 'Booking',
    render: (r) => (
      <>
        <Link to={`/bookings/${r.booking.id}`} className="whitespace-nowrap font-mono text-xs underline">{r.booking.reference}</Link>
        <span className="block text-xs text-sage">{r.renter.fullName} · {formatWhen(r.booking.startAt)}</span>
      </>
    ),
  },
  {
    key: 'status', header: 'Status',
    render: (r) => (
      <span className="flex flex-wrap gap-1">
        <Tag tone={ATTENTION.has(r.status) ? 'warn' : 'muted'}>{paymentStatusLabel(r.component, r.status)}</Tag>
        {r.recordingMode === 'simulated' && <Tag tone="warn">Simulated</Tag>}
      </span>
    ),
  },
  {
    key: 'renter', header: 'Renter confirmation',
    render: (r) => (r.renterAcknowledgement === 'not_required'
      ? <span className="text-sage">Not needed</span>
      : <span className={r.renterAcknowledgement === 'disputed' ? 'font-medium text-danger' : ''}>{ACKNOWLEDGEMENT_LABELS[r.renterAcknowledgement]}</span>),
  },
  { key: 'updated', header: 'Updated', render: (r) => <span className="text-xs">{formatDateTime(r.updatedAt)}</span> },
];

const STATUS_OPTIONS = [
  ...Object.entries(FEE_STATUS_LABELS).map(([value, label]) => ({ value, label: `Fee: ${label}` })),
  ...Object.entries(DEPOSIT_STATUS_LABELS).filter(([value]) => !(value in FEE_STATUS_LABELS)).map(([value, label]) => ({ value, label: `Deposit: ${label}` })),
];

export default function OwnerPaymentsPage() {
  const [filters, setFilter] = useUrlFilters(['component', 'status']);
  const state = useAsync((signal) => listOwnerPayments(filters, { signal }), [filters.component, filters.status, filters.page]);

  return (
    <div>
      <PageTitle title="Payments and deposits"
        description="Records of the rental fees and deposits for your bookings. EquipShare does not move money; record what was paid or returned on each booking’s page." />
      <div className="flex flex-wrap gap-2">
        <FilterSelect label="Type" value={filters.component} onChange={(v) => setFilter('component', v)}
          options={[{ value: '', label: 'Fees and deposits' }, { value: 'rental_fee', label: 'Rental fees' }, { value: 'security_deposit', label: 'Security deposits' }]} />
        <FilterSelect label="Status" value={filters.status} onChange={(v) => setFilter('status', v)}
          options={[{ value: '', label: 'Any status' }, ...STATUS_OPTIONS]} />
      </div>
      <ListState {...state} onRetry={state.reload} emptyText="No payment records yet. They are created when you approve a booking.">
        <DataTable caption="Payment and deposit records" columns={COLUMNS} rows={state.data?.items ?? []} />
        <div className="mt-4"><Pagination page={state.data?.page} totalPages={state.data?.totalPages} onChange={(p) => setFilter('page', p)} /></div>
      </ListState>
    </div>
  );
}
