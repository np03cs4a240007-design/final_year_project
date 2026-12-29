// The signed-in renter's or owner's own problem reports and their outcome.
import { Link } from 'react-router-dom';
import { listMyReports } from '../api/reports.js';
import { Tag } from '../components/admin/AdminList.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { REPORT_CATEGORY_LABELS, REPORT_STATUS_LABELS } from '../utils/admin.js';
import { formatDateTime } from '../utils/format.js';
import { REPORT_TONE } from './admin/AdminReportsPage.jsx';

function about(report) {
  if (report.booking) return <>Booking <Link to={`/bookings/${report.booking.id}`} className="font-mono underline">{report.booking.reference}</Link></>;
  if (report.equipment) return <>Listing <Link to={`/equipment/${report.equipment.id}`} className="underline">{report.equipment.title}</Link></>;
  return <>{report.reportedUser?.fullName}</>;
}

export default function MyReportsPage() {
  const { status, data, error, reload } = useAsync((signal) => listMyReports({ signal }), []);

  return (
    <div className="max-w-3xl">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">My reports</h1>
      <p className="mt-1 text-sm text-sage">
        Problems you reported to EquipShare administrators. Administrators review each one and record the outcome here; nothing is decided automatically.
        To report something new, use “Report a problem” on the booking or listing.
      </p>
      {status === 'loading' && !data && <p role="status" className="mt-6 text-sage">Loading…</p>}
      {error && !data && (
        <p role="alert" className="mt-6 text-sm text-danger">{error.message} <button type="button" onClick={reload} className="underline">Try again</button></p>
      )}
      {data && data.items.length === 0 && <p className="mt-6 border border-dashed border-line p-4 text-sm text-sage">You have not reported anything.</p>}
      {data && data.items.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {data.items.map((report) => (
            <li key={report.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="font-medium">#{report.id} {REPORT_CATEGORY_LABELS[report.category]} · <span className="font-normal">{about(report)}</span></p>
                <Tag tone={REPORT_TONE[report.status]}>{REPORT_STATUS_LABELS[report.status]}</Tag>
              </div>
              <p className="text-xs text-sage">Sent {formatDateTime(report.createdAt)}</p>
              <p className="mt-1 whitespace-pre-line text-sage">{report.description}</p>
              {report.resolutionNote && (
                <p className="mt-2 border-l-2 border-forest pl-2">
                  <span className="text-xs text-sage">Outcome, {formatDateTime(report.resolvedAt)}: </span>{report.resolutionNote}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
