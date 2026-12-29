// Administrators: every listing with its owner, open reports and bookings. Listings with open
// reports come first; each opens a detail page with the moderation decisions.
import { Link } from 'react-router-dom';
import { listAdminListings } from '../../api/admin.js';
import Pagination from '../../components/Pagination.jsx';
import { FilterSelect, ListState, PageHeader, SearchBox, Tag, useUrlFilters } from '../../components/admin/AdminList.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import { RatingSummary } from '../../components/review/Stars.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { formatInstantDate } from '../../utils/format.js';
import { STATUS_LABELS, formatRate } from '../../utils/listing.js';

export const LISTING_STATUS_TONE = { active: 'ok', suspended: 'danger', inactive: 'muted', draft: 'muted' };

const COLUMNS = [
  {
    key: 'title', header: 'Listing', primary: true,
    render: (l) => (
      <>
        <Link to={`/admin/listings/${l.id}`} className="font-medium hover:underline">{l.title}</Link>
        <span className="block text-xs text-sage">{l.city} · {formatRate(l.rentalRate)} · listed {formatInstantDate(l.createdAt)}</span>
      </>
    ),
  },
  {
    key: 'owner', header: 'Owner',
    render: (l) => (
      <>
        <Link to={`/admin/users/${l.owner.id}`} className="underline">{l.owner.fullName}</Link>
        {l.owner.accountStatus === 'suspended' && <span className="block text-xs text-danger">Owner suspended</span>}
      </>
    ),
  },
  {
    key: 'status', header: 'Status',
    render: (l) => (
      <span className="flex flex-wrap gap-1">
        <Tag tone={LISTING_STATUS_TONE[l.status]}>{STATUS_LABELS[l.status]}</Tag>
        {l.isDemoData && <Tag>Demo data</Tag>}
      </span>
    ),
  },
  { key: 'reports', header: 'Open reports', render: (l) => (l.openReports > 0 ? <Tag tone="warn">{l.openReports}</Tag> : <span className="text-sage">0</span>) },
  { key: 'bookings', header: 'Bookings (open / all)', render: (l) => `${l.openBookings} / ${l.totalBookings}` },
  { key: 'rating', header: 'Rating', render: (l) => <RatingSummary rating={l.rating} size={11} className="text-xs" emptyText="None yet" /> },
];

export default function AdminListingsPage() {
  const [filters, setFilter] = useUrlFilters(['q', 'status']);
  const state = useAsync((signal) => listAdminListings(filters, { signal }), [filters.q, filters.status, filters.page]);

  return (
    <div>
      <PageHeader title="Listings">Open a listing to approve it, remove it from the marketplace, or restore it. Every decision needs a reason and is audit-logged.</PageHeader>
      <div className="flex flex-wrap gap-2">
        <SearchBox value={filters.q} onSearch={(q) => setFilter('q', q)} label="Search listings" placeholder="Title, owner, email or city" />
        <FilterSelect label="Status" value={filters.status} onChange={(v) => setFilter('status', v)}
          options={[{ value: '', label: 'Any status' }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))]} />
      </div>
      <ListState {...state} onRetry={state.reload} emptyText="No listings match these filters.">
        <DataTable caption="Listings" columns={COLUMNS} rows={state.data?.items ?? []} />
        <div className="mt-4"><Pagination page={state.data?.page} totalPages={state.data?.totalPages} onChange={(p) => setFilter('page', p)} /></div>
      </ListState>
    </div>
  );
}
