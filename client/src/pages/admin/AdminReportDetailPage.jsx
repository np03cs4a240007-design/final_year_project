// Administrators: one report. Shows what it is about (with links to act on the booking,
// listing or account), its history of notes and status changes, and the update form.
// The note that resolves or dismisses a report is shown to the reporter.
import { useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getAdminReport, updateAdminReport } from '../../api/admin.js';
import { getConditionReports } from '../../api/condition.js';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import FormMessage from '../../components/FormMessage.jsx';
import { Tag } from '../../components/admin/AdminList.jsx';
import ConditionReportsPanel from '../../components/condition/ConditionReportsPanel.jsx';
import { inputClass } from '../../components/form/TextField.jsx';
import PaymentPanel from '../../components/payment/PaymentPanel.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { ACCOUNT_STATUS_LABELS, REPORT_CATEGORY_LABELS, REPORT_STATUS_LABELS, REPORT_TARGET_LABELS } from '../../utils/admin.js';
import { BOOKING_STATUS_LABELS } from '../../utils/booking.js';
import { formatDateTime } from '../../utils/format.js';
import { STATUS_LABELS as LISTING_STATUS_LABELS } from '../../utils/listing.js';
import { REPORT_TONE } from './AdminReportsPage.jsx';

const CLOSING = new Set(['resolved', 'dismissed']);

// Evidence from the linked booking: both parties' condition reports (photos, notes,
// corrections) and the payment and deposit records, where claims and disputes are decided.
function BookingEvidence({ booking }) {
  const condition = useAsync((signal) => getConditionReports(booking.id, { signal }), [booking.id]);
  return (
    <section className="mt-6 space-y-6 border-t border-line pt-4" aria-label="Evidence from the linked booking">
      <p className="text-sm text-sage">Evidence from booking <span className="font-mono">{booking.reference}</span>, as recorded by the renter and owner.</p>
      <ConditionReportsPanel condition={condition.data} status={condition.status} error={condition.error} onRetry={condition.reload} />
      <PaymentPanel bookingId={booking.id} bookingStatus={booking.status} />
    </section>
  );
}

export default function AdminReportDetailPage() {
  const { id } = useParams();
  const { status, data: report, error, setData } = useAsync((signal) => getAdminReport(id, { signal }), [id]);
  const noteId = useId();
  const statusId = useId();
  const [nextStatus, setNextStatus] = useState('');
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const [message, setMessage] = useState(null);

  if (status === 'loading' && !report) return <p role="status" className="text-sage">Loading report…</p>;
  if (error && !report) return <p role="alert" className="text-danger">{error.status === 404 ? 'This report does not exist.' : error.message}</p>;

  const options = [
    ...(CLOSING.has(report.status) ? [] : [{ value: report.status, label: `Keep ${REPORT_STATUS_LABELS[report.status].toLowerCase()}, add a note` }]),
    ...report.allowedStatuses.map((value) => ({ value, label: value === 'under_review' && CLOSING.has(report.status) ? 'Reopen (under review)' : `Mark ${REPORT_STATUS_LABELS[value].toLowerCase()}` })),
  ];
  const chosen = nextStatus || options[0]?.value;

  function start(event) {
    event.preventDefault();
    if (note.trim().length < 5) return setFormError('Write a note of at least 5 characters about what was checked or done.');
    setFormError(null);
    return setConfirming(true);
  }

  async function submit() {
    setBusy(true);
    try {
      const updated = await updateAdminReport(report.id, chosen, note.trim());
      setData(updated);
      setMessage({ tone: 'success', text: 'Saved. The change is in the report history and the audit log.' });
      setNote('');
      setNextStatus('');
      setConfirming(false);
    } catch (requestError) {
      setFormError(requestError.message);
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl">
      <Link to="/admin/reports" className="text-sm text-sage hover:text-ink">← Reports</Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Report #{report.id}: {REPORT_CATEGORY_LABELS[report.category]}</h1>
        <Tag tone={REPORT_TONE[report.status]}>{REPORT_STATUS_LABELS[report.status]}</Tag>
      </div>
      <p className="text-sm text-sage">
        Filed by <Link to={`/admin/users/${report.reporter.id}`} className="underline">{report.reporter.fullName}</Link> ({report.reporter.role}) on {formatDateTime(report.createdAt)}
      </p>
      <p className="mt-4 whitespace-pre-line border-l-2 border-line pl-3">{report.description}</p>

      <section className="mt-6" aria-labelledby="about-heading">
        <h2 id="about-heading" className="font-semibold">About ({REPORT_TARGET_LABELS[report.targetType].toLowerCase()})</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {report.booking && (
            <li>Booking <Link to={`/bookings/${report.booking.id}`} className="font-mono underline">{report.booking.reference}</Link> · {BOOKING_STATUS_LABELS[report.booking.status]}
              <span className="text-xs text-sage"> (open it to cancel, review payments, handover and condition records)</span></li>
          )}
          {report.equipment && (
            <li>Listing <Link to={`/equipment/${report.equipment.id}`} className="underline">{report.equipment.title}</Link> · {LISTING_STATUS_LABELS[report.equipment.status]}
              {' '}· <Link to={`/admin/listings/${report.equipment.id}`} className="underline">manage listing</Link>
              {report.otherReports.aboutListing > 0 && <span className="text-xs text-warn"> · {report.otherReports.aboutListing} other report(s) about it</span>}</li>
          )}
          {report.reportedUser && (
            <li>{report.targetType === 'user' ? 'Person' : 'Other party'}: <Link to={`/admin/users/${report.reportedUser.id}`} className="underline">{report.reportedUser.fullName}</Link>
              {' '}({report.reportedUser.role}, {ACCOUNT_STATUS_LABELS[report.reportedUser.accountStatus].toLowerCase()})
              {report.otherReports.aboutRelatedUser > 0 && <span className="text-xs text-warn"> · {report.otherReports.aboutRelatedUser} other report(s) involve them</span>}</li>
          )}
        </ul>
      </section>

      {report.booking && <BookingEvidence booking={report.booking} />}

      <section className="mt-6" aria-labelledby="history-heading">
        <h2 id="history-heading" className="font-semibold">History</h2>
        {report.events.length === 0 ? <p className="mt-1 text-sm text-sage">No action recorded yet.</p> : (
          <ol className="mt-2 space-y-2 border-l border-line pl-4 text-sm">
            {report.events.map((event, index) => (
              <li key={index}>
                <p className="text-xs text-sage">
                  {formatDateTime(event.at)} · {event.admin.fullName} ·{' '}
                  {event.fromStatus === event.toStatus ? 'note' : `${REPORT_STATUS_LABELS[event.fromStatus]} → ${REPORT_STATUS_LABELS[event.toStatus]}`}
                </p>
                <p className="whitespace-pre-line">{event.note}</p>
              </li>
            ))}
          </ol>
        )}
        {report.resolutionNote && <p className="mt-3 text-sm"><span className="text-sage">Outcome shown to the reporter: </span>“{report.resolutionNote}”</p>}
      </section>

      <form onSubmit={start} noValidate className="mt-6 space-y-3 border-t border-line pt-4">
        <h2 className="font-semibold">Record review or action</h2>
        <div><FormMessage tone={message?.tone}>{message?.text}</FormMessage></div>
        <div>
          <label htmlFor={statusId} className="block text-sm font-medium">Status</label>
          <select id={statusId} value={chosen} onChange={(e) => setNextStatus(e.target.value)} className={`${inputClass} border-line text-sm`}>
            {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={noteId} className="block text-sm font-medium">Note {CLOSING.has(chosen) && !CLOSING.has(report.status) ? '(shown to the reporter as the outcome)' : '(internal)'}</label>
          <textarea id={noteId} rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="What was checked, what was decided, and any action taken (e.g. listing suspended, fee refund recorded)."
            className={`${inputClass} ${formError ? 'border-danger' : 'border-line'} text-sm`} />
          {formError && <p role="alert" className="mt-1 text-sm text-danger">{formError}</p>}
        </div>
        <button type="submit" className="rounded bg-forest px-4 py-2 text-sm font-medium text-on-primary hover:bg-forest-dark">Save</button>
      </form>

      <ConfirmDialog open={confirming} title="Save this update?" confirmLabel="Save" tone={CLOSING.has(chosen) ? 'danger' : 'primary'}
        busy={busy} onConfirm={submit} onCancel={() => setConfirming(false)}>
        <p>Status: <strong>{REPORT_STATUS_LABELS[chosen]}</strong>. The note and your name are kept in the report history and the audit log.</p>
        {CLOSING.has(chosen) && !CLOSING.has(report.status) && <p className="mt-2">The reporter will see this note as the outcome.</p>}
      </ConfirmDialog>
    </div>
  );
}
