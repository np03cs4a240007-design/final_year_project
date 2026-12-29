// Administrators: the report queue. Open and under-review reports come first.
import { Link } from 'react-router-dom';
import { listAdminReports } from '../../api/admin.js';
import Pagination from '../../components/Pagination.jsx';
import { FilterSelect, ListState, PageHeader, SearchBox, Tag, useUrlFilters } from '../../components/admin/AdminList.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { REPORT_CATEGORY_LABELS, REPORT_STATUS_LABELS, REPORT_TARGET_LABELS } from '../../utils/admin.js';
import { formatDateTime } from '../../utils/format.js';

export const REPORT_TONE = { open: 'warn', under_review: 'warn', resolved: 'ok', dismissed: 'muted' };

function targetText(report) {
  if (report.targetType === 'booking') return `Booking ${report.booking.reference}${report.reportedUser ? ` with ${report.reportedUser.fullName}` : ''}`;
  if (report.targetType === 'equipment') return `Listing “${report.equipment.title}”`;
  return `Person: ${report.reportedUser.fullName}`;
}

export default function AdminReportsPage() {
  const [filters, setFilter] = useUrlFilters(['q', 'status', 'targetType', 'category']);
  const state = useAsync((signal) => listAdminReports(filters, { signal }), [filters.q, filters.status, filters.targetType, filters.category, filters.page]);

  return (
    <div>
      <PageHeader title="Reports">Problems reported by renters and owners. Nothing is decided automatically: review each report, act through the normal tools, and record what was done.</PageHeader>
      <div className="flex flex-wrap gap-2">
        <SearchBox value={filters.q} onSearch={(q) => setFilter('q', q)} label="Search reports" placeholder="Text, person, booking or listing" />
        <FilterSelect label="Status" value={filters.status} onChange={(v) => setFilter('status', v)}
          options={[{ value: '', label: 'Any status' }, { value: 'active', label: 'Needing attention' }, ...Object.entries(REPORT_STATUS_LABELS).map(([value, label]) => ({ value, label }))]} />
        <FilterSelect label="About" value={filters.targetType} onChange={(v) => setFilter('targetType', v)}
          options={[{ value: '', label: 'About anything' }, ...Object.entries(REPORT_TARGET_LABELS).map(([value, label]) => ({ value, label }))]} />
        <FilterSelect label="Category" value={filters.category} onChange={(v) => setFilter('category', v)}
          options={[{ value: '', label: 'Any category' }, ...Object.entries(REPORT_CATEGORY_LABELS).map(([value, label]) => ({ value, label }))]} />
      </div>

      <ListState {...state} onRetry={state.reload} emptyText="No reports match these filters.">
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {state.data?.items.map((report) => (
            <li key={report.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
              <div className="min-w-0">
                <Link to={`/admin/reports/${report.id}`} className="font-medium hover:underline">#{report.id} {REPORT_CATEGORY_LABELS[report.category]}: {targetText(report)}</Link>
                <p className="line-clamp-2 text-sage">{report.description}</p>
                <p className="text-xs text-sage">By {report.reporter.fullName} ({report.reporter.role}) · {formatDateTime(report.createdAt)}</p>
              </div>
              <Tag tone={REPORT_TONE[report.status]}>{REPORT_STATUS_LABELS[report.status]}</Tag>
            </li>
          ))}
        </ul>
        <div className="mt-4"><Pagination page={state.data?.page} totalPages={state.data?.totalPages} onChange={(p) => setFilter('page', p)} /></div>
      </ListState>
    </div>
  );
}
