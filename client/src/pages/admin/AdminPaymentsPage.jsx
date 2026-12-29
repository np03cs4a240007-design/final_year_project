// Administrators: payment and deposit RECORDS (EquipShare moves no money). Read-only list;
// outcomes are recorded on the booking page by the person who handled the money.
import { listAdminPayments } from '../../api/admin.js';
import Pagination from '../../components/Pagination.jsx';
import { FilterSelect, ListState, PageHeader, SearchBox, useUrlFilters } from '../../components/admin/AdminList.jsx';
import PaymentRecordsTable from '../../components/admin/PaymentRecordsTable.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { ACKNOWLEDGEMENT_LABELS, DEPOSIT_STATUS_LABELS, FEE_STATUS_LABELS } from '../../utils/payment.js';

const STATUS_OPTIONS = [
  ...Object.entries(FEE_STATUS_LABELS).map(([value, label]) => ({ value, label: `Fee: ${label}` })),
  ...Object.entries(DEPOSIT_STATUS_LABELS).filter(([value]) => !(value in FEE_STATUS_LABELS)).map(([value, label]) => ({ value, label: `Deposit: ${label}` })),
];

export default function AdminPaymentsPage() {
  const [filters, setFilter] = useUrlFilters(['q', 'component', 'status', 'acknowledgement']);
  const state = useAsync((signal) => listAdminPayments(filters, { signal }), [filters.q, filters.component, filters.status, filters.acknowledgement, filters.page]);

  return (
    <div>
      <PageHeader title="Payment records">
        Records of payments made outside EquipShare; nothing here moves money. Administrators cannot record that money was paid or
        refunded: only the owner who handled it can, and a refund shows as succeeded only once they confirm it.
      </PageHeader>
      <div className="flex flex-wrap gap-2">
        <SearchBox value={filters.q} onSearch={(q) => setFilter('q', q)} label="Search payment records" placeholder="Booking reference or equipment" />
        <FilterSelect label="Type" value={filters.component} onChange={(v) => setFilter('component', v)}
          options={[{ value: '', label: 'Fee and deposit' }, { value: 'rental_fee', label: 'Rental fee' }, { value: 'security_deposit', label: 'Security deposit' }]} />
        <FilterSelect label="Status" value={filters.status} onChange={(v) => setFilter('status', v)}
          options={[{ value: '', label: 'Any status' }, ...STATUS_OPTIONS]} />
        <FilterSelect label="Renter acknowledgement" value={filters.acknowledgement} onChange={(v) => setFilter('acknowledgement', v)}
          options={[{ value: '', label: 'Any acknowledgement' }, ...Object.entries(ACKNOWLEDGEMENT_LABELS).map(([value, label]) => ({ value, label }))]} />
      </div>

      <ListState {...state} onRetry={state.reload} emptyText="No payment records match these filters.">
        <PaymentRecordsTable caption="Payment records" records={state.data?.items ?? []} />
        <div className="mt-4"><Pagination page={state.data?.page} totalPages={state.data?.totalPages} onChange={(p) => setFilter('page', p)} /></div>
      </ListState>
    </div>
  );
}
