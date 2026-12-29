// Administrators: the audit log of consequential administrative actions (append-only).
// Each row: who acted, what they did, to which record, when, and the recorded outcome.
import { Link } from 'react-router-dom';
import { listAuditLogs } from '../../api/admin.js';
import Pagination from '../../components/Pagination.jsx';
import { FilterSelect, ListState, PageHeader, useUrlFilters } from '../../components/admin/AdminList.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { auditActionLabel, auditTargetLink } from '../../utils/admin.js';
import { formatDateTime } from '../../utils/format.js';

const TARGETS = { user: 'Account', equipment: 'Listing', booking: 'Booking', user_report: 'Report', payment_record: 'Payment record', review: 'Review' };
const ACTION_GROUPS = { user: 'Account actions', equipment: 'Listing decisions', booking: 'Booking cancellations', report: 'Report handling', payment: 'Payment and deposit decisions', review: 'Review moderation' };

// The recorded outcome: the before → after values the server stored with the action.
function Outcome({ details }) {
  if (!details) return <span className="text-sage">Recorded</span>;
  const { from, to, ...rest } = details;
  const extra = Object.entries(rest).filter(([, value]) => value !== null && value !== undefined);
  return (
    <>
      {from !== undefined && <span className="block">{String(from)} → {String(to)}</span>}
      {extra.length > 0 && (
        <span className="block font-mono text-xs text-sage">
          {extra.map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`).join(' · ')}
        </span>
      )}
    </>
  );
}

const COLUMNS = [
  {
    key: 'action', header: 'Action', primary: true,
    render: (entry) => (
      <>
        <span className="font-medium">{auditActionLabel(entry.action)}</span>
        {entry.reason && <span className="block text-sage">“{entry.reason}”</span>}
      </>
    ),
  },
  {
    key: 'target', header: 'Record',
    render: (entry) => {
      const link = auditTargetLink(entry);
      const text = `${TARGETS[entry.targetType]} #${entry.targetId}`;
      return link ? <Link to={link} className="whitespace-nowrap underline">{text}</Link> : text;
    },
  },
  { key: 'actor', header: 'Administrator', render: (entry) => (entry.admin.id ? <Link to={`/admin/users/${entry.admin.id}`} className="underline">{entry.admin.fullName}</Link> : entry.admin.fullName) },
  { key: 'when', header: 'When', render: (entry) => <span className="whitespace-nowrap text-xs">{formatDateTime(entry.at)}</span> },
  { key: 'outcome', header: 'Outcome', render: (entry) => <Outcome details={entry.details} /> },
];

export default function AdminAuditLogPage() {
  const [filters, setFilter] = useUrlFilters(['targetType', 'action']);
  const state = useAsync((signal) => listAuditLogs(filters, { signal }), [filters.targetType, filters.action, filters.page]);

  return (
    <div>
      <PageHeader title="Audit log">Every suspension, listing decision, cancellation, payment or deposit decision, report update and review decision made by an administrator, newest first. Entries cannot be edited or removed.</PageHeader>
      <div className="flex flex-wrap gap-2">
        <FilterSelect label="Record type" value={filters.targetType} onChange={(v) => setFilter('targetType', v)}
          options={[{ value: '', label: 'All records' }, ...Object.entries(TARGETS).map(([value, label]) => ({ value, label }))]} />
        <FilterSelect label="Action" value={filters.action} onChange={(v) => setFilter('action', v)}
          options={[{ value: '', label: 'All actions' }, ...Object.entries(ACTION_GROUPS).map(([value, label]) => ({ value: `${value}.`, label }))]} />
      </div>

      <ListState {...state} onRetry={state.reload} emptyText="No administrative actions match these filters.">
        <DataTable caption="Audit log" columns={COLUMNS} rows={state.data?.items ?? []} />
        <div className="mt-4"><Pagination page={state.data?.page} totalPages={state.data?.totalPages} onChange={(p) => setFilter('page', p)} /></div>
      </ListState>
    </div>
  );
}
