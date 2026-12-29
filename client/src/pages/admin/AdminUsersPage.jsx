// Administrators: every account, searchable by name, email or city and filterable by role
// and status. Suspension happens on each user's page.
import { Link } from 'react-router-dom';
import { listAdminUsers } from '../../api/admin.js';
import Pagination from '../../components/Pagination.jsx';
import { FilterSelect, ListState, PageHeader, SearchBox, Tag, useUrlFilters } from '../../components/admin/AdminList.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { ROLE_LABELS } from '../../utils/admin.js';
import { formatInstantDate } from '../../utils/format.js';

const COLUMNS = [
  {
    key: 'name', header: 'Account', primary: true,
    render: (user) => (
      <>
        <Link to={`/admin/users/${user.id}`} className="font-medium hover:underline">{user.fullName}</Link>
        <span className="block break-all text-xs text-sage">{user.email}</span>
      </>
    ),
  },
  { key: 'role', header: 'Role', render: (user) => ROLE_LABELS[user.role] },
  {
    key: 'status', header: 'Status',
    render: (user) => (
      <span className="flex flex-wrap gap-1">
        <Tag tone={user.accountStatus === 'suspended' ? 'danger' : 'ok'}>{user.accountStatus}</Tag>
        {user.isDemoData && <Tag>Demo data</Tag>}
      </span>
    ),
  },
  { key: 'activity', header: 'Listings / rentals', render: (user) => `${user.listingCount} / ${user.rentalCount}` },
  {
    key: 'reports', header: 'Open reports',
    render: (user) => (user.openReportsAgainst > 0 ? <Tag tone="warn">{user.openReportsAgainst}</Tag> : <span className="text-sage">0</span>),
  },
  { key: 'joined', header: 'Joined', render: (user) => formatInstantDate(user.createdAt) },
  { key: 'login', header: 'Last login', render: (user) => (user.lastLoginAt ? formatInstantDate(user.lastLoginAt) : <span className="text-sage">Never</span>) },
];

export default function AdminUsersPage() {
  const [filters, setFilter] = useUrlFilters(['q', 'role', 'status']);
  const state = useAsync((signal) => listAdminUsers(filters, { signal }), [filters.q, filters.role, filters.status, filters.page]);

  return (
    <div>
      <PageHeader title="Users">Accounts are never deleted. Suspending one signs it out and hides its listings; its rentals, payments and reports stay on record.</PageHeader>
      <div className="flex flex-wrap gap-2">
        <SearchBox value={filters.q} onSearch={(q) => setFilter('q', q)} label="Search users" placeholder="Name, email or city" />
        <FilterSelect label="Role" value={filters.role} onChange={(v) => setFilter('role', v)}
          options={[{ value: '', label: 'All roles' }, ...Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))]} />
        <FilterSelect label="Status" value={filters.status} onChange={(v) => setFilter('status', v)}
          options={[{ value: '', label: 'Any status' }, { value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }]} />
      </div>

      <ListState {...state} onRetry={state.reload} emptyText="No accounts match these filters.">
        <DataTable caption="Users" columns={COLUMNS} rows={state.data?.items ?? []} />
        <div className="mt-4"><Pagination page={state.data?.page} totalPages={state.data?.totalPages} onChange={(p) => setFilter('page', p)} /></div>
      </ListState>
    </div>
  );
}
