// Administrators: review moderation. Hiding or restoring changes only whether a review is
// shown and counted; the rating and text are never edited. A reason is required and both
// the action and the reason are kept in the audit log.
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { listReviewsForModeration, moderateReview } from '../../api/reviews.js';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import FormMessage from '../../components/FormMessage.jsx';
import Pagination from '../../components/Pagination.jsx';
import { inputClass } from '../../components/form/TextField.jsx';
import { StarRow } from '../../components/review/Stars.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { formatDateTime } from '../../utils/format.js';

const FILTERS = [{ value: '', label: 'All' }, { value: 'published', label: 'Published' }, { value: 'hidden', label: 'Hidden' }];

export default function ReviewModerationPage() {
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const { status, data, error, reload } = useAsync((signal) => listReviewsForModeration({ status: filter || undefined, page, signal }), [filter, page]);
  const [dialog, setDialog] = useState(null); // { review, action }
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState(null);
  const [message, setMessage] = useState(null);
  const reasonId = useId();

  async function confirm() {
    if (reason.trim().length < 5) return setDialogError('Give a reason of at least 5 characters. It is recorded in the audit log.');
    setBusy(true);
    setDialogError(null);
    try {
      await moderateReview(dialog.review.id, dialog.action, reason.trim());
      setMessage({ tone: 'success', text: `Review ${dialog.action === 'hide' ? 'hidden' : 'restored'}. The action and reason are in the audit log.` });
      setDialog(null);
      reload();
    } catch (requestError) {
      setDialogError(requestError.message);
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  return (
    <div className="max-w-4xl">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Review moderation</h1>
      <p className="mt-1 text-sm text-sage">
        Hide reviews that break the content rules (abuse, personal data, spam). Hidden reviews keep their text for the record, disappear
        from listings and stop counting towards averages. Restore them if the decision changes.
      </p>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((option) => (
          <button key={option.value} type="button" aria-pressed={filter === option.value} onClick={() => { setFilter(option.value); setPage(1); }}
            className={`rounded border px-3 py-1 text-sm ${filter === option.value ? 'border-forest bg-forest-tint font-medium text-forest' : 'border-line hover:border-sage'}`}>
            {option.label}
          </button>
        ))}
      </div>
      <div className="mt-3"><FormMessage tone={message?.tone}>{message?.text}</FormMessage></div>

      {status === 'loading' && !data && <p role="status" className="mt-4 text-sage">Loading reviews…</p>}
      {error && !data && (
        <div role="alert" className="mt-4 text-sm">
          <p className="text-danger">{error.message}</p>
          <button type="button" onClick={reload} className="mt-1 font-medium text-forest underline underline-offset-4">Try again</button>
        </div>
      )}
      {data && data.items.length === 0 && <p className="mt-6 text-sage">No {filter || ''} reviews.</p>}
      {data && data.items.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {data.items.map((review) => (
            <li key={review.id} className="py-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <StarRow value={review.rating} />
                    <span className="font-medium">{review.rating} of 5 · {review.subject === 'owner' ? 'Owner review' : 'Equipment review'}</span>
                    <span className={`border px-1 text-[11px] uppercase tracking-wide ${review.status === 'hidden' ? 'border-warn text-warn' : 'border-line text-sage'}`}>{review.status}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-sage">
                    {review.reviewer.fullName} · <Link to={`/equipment/${review.equipment.id}`} className="underline">{review.equipment.title}</Link> ·{' '}
                    <Link to={`/bookings/${review.booking.id}`} className="font-mono underline">{review.booking.reference}</Link> · {formatDateTime(review.createdAt)}
                  </p>
                  {review.comment ? <p className="mt-1 whitespace-pre-line">{review.comment}</p> : <p className="mt-1 text-sage">No written review.</p>}
                  {review.moderationHistory.length > 0 && (
                    <ol className="mt-2 space-y-1 border-l-2 border-line pl-3 text-xs text-sage">
                      {review.moderationHistory.map((event, index) => (
                        <li key={index}>{event.action === 'hide' ? 'Hidden' : 'Restored'} {formatDateTime(event.at)}: “{event.reason}”</li>
                      ))}
                    </ol>
                  )}
                </div>
                <button type="button" onClick={() => { setDialog({ review, action: review.status === 'hidden' ? 'restore' : 'hide' }); setReason(''); setDialogError(null); }}
                  className={`rounded border px-3 py-1 font-medium ${review.status === 'hidden' ? 'border-forest text-forest hover:bg-forest-tint' : 'border-line text-danger hover:border-danger'}`}>
                  {review.status === 'hidden' ? 'Restore' : 'Hide'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && data.totalPages > 1 && <div className="mt-4"><Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} /></div>}

      <ConfirmDialog
        open={Boolean(dialog)}
        title={dialog?.action === 'hide' ? 'Hide this review?' : 'Restore this review?'}
        confirmLabel={dialog?.action === 'hide' ? 'Hide review' : 'Restore review'}
        tone={dialog?.action === 'hide' ? 'danger' : 'primary'}
        busy={busy}
        error={dialogError}
        onConfirm={confirm}
        onCancel={() => setDialog(null)}
      >
        {dialog && (<>
          <p>{dialog.action === 'hide'
            ? 'It will no longer be shown on the listing or counted in averages. Its text is kept, and its author will see that it was hidden and why.'
            : 'It will be shown and counted again.'}</p>
          <label htmlFor={reasonId} className="mt-2 block text-sm font-medium text-ink">Reason (recorded in the audit log)</label>
          <textarea id={reasonId} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputClass} border-line text-sm`} />
        </>)}
      </ConfirmDialog>
    </div>
  );
}
