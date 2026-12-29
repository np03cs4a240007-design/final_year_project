// Administrators: booking inspection. Read-only here; a booking's own page shows its
// history, handover, condition records and payments, and the admin cancellation action.
import { Link } from 'react-router-dom';
import { listAdminBookings } from '../../api/admin.js';
import Pagination from '../../components/Pagination.jsx';
import { FilterSelect, ListState, PageHeader, SearchBox, Tag, useUrlFilters } from '../../components/admin/AdminList.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { BOOKING_STATUS_LABELS, formatWhen } from '../../utils/booking.js';
import { formatNPR } from '../../utils/format.js';

const COLUMNS = [
  {
    key: 'ref', header: 'Booking', primary: true,
    render: (b) => (
      <>
        <Link to={`/bookings/${b.id}`} className="whitespace-nowrap font-mono font-medium text-ink underline">{b.reference}</Link>
        <span className="block text-xs text-sage"><Link to={`/admin/listings/${b.equipment.id}`} className="hover:underline">{b.equipment.title}</Link></span>
      </>
    ),
  },
  { key: 'renter', header: 'Renter', render: (b) => <Link to={`/admin/users/${b.renter.id}`} className="underline">{b.renter.fullName}</Link> },
  { key: 'owner', header: 'Owner', render: (b) => <Link to={`/admin/users/${b.owner.id}`} className="underline">{b.owner.fullName}</Link> },
  { key: 'dates', header: 'Dates', render: (b) => <span className="whitespace-nowrap">{formatWhen(b.startAt)}<span className="block">→ {formatWhen(b.endAt)}</span></span> },
  {
    key: 'amount', header: 'Fee + deposit',
    render: (b) => <span className="whitespace-nowrap">{formatNPR(b.rentalAmount)}<span className="block text-xs text-sage">+ {formatNPR(b.depositAmount)}</span></span>,
  },
  {
    key: 'status', header: 'Status',
    render: (b) => (
      <span className="flex flex-wrap gap-1">
        <Tag tone={b.isCurrent ? 'ok' : 'muted'}>{BOOKING_STATUS_LABELS[b.status]}</Tag>
        {!b.isCurrent && <Tag>History</Tag>}
      </span>
    ),
  },
];

export default function AdminBookingsPage() {
  const [filters, setFilter] = useUrlFilters(['q', 'status', 'period']);
  const state = useAsync((signal) => listAdminBookings(filters, { signal }), [filters.q, filters.status, filters.period, filters.page]);

  return (
    <div>
      <PageHeader title="Bookings">“Current” means pending, confirmed or out on rental now; everything else is rental history. Open a booking to see its full record.</PageHeader>
      <div className="flex flex-wrap gap-2">
        <SearchBox value={filters.q} onSearch={(q) => setFilter('q', q)} label="Search bookings" placeholder="Reference, equipment, renter or owner" />
        <FilterSelect label="Period" value={filters.period} onChange={(v) => setFilter('period', v)}
          options={[{ value: '', label: 'Current and history' }, { value: 'current', label: 'Current only' }, { value: 'history', label: 'History only' }]} />
        <FilterSelect label="Status" value={filters.status} onChange={(v) => setFilter('status', v)}
          options={[{ value: '', label: 'Any status' }, ...Object.entries(BOOKING_STATUS_LABELS).map(([value, label]) => ({ value, label }))]} />
      </div>

      <ListState {...state} onRetry={state.reload} emptyText="No bookings match these filters.">
        <DataTable caption="Bookings" columns={COLUMNS} rows={state.data?.items ?? []} rowClassName={(b) => (b.isCurrent ? '' : 'text-sage')} />
        <div className="mt-4"><Pagination page={state.data?.page} totalPages={state.data?.totalPages} onChange={(p) => setFilter('page', p)} /></div>
      </ListState>
    </div>
  );
}
