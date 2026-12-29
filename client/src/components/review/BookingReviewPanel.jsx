// Reviews on a booking's page. The renter of a completed rental writes one review of the
// equipment and one of the owner; everyone involved sees what was written and whether a
// moderator has hidden it. Reviews cannot be edited afterwards, so the form says so.
import { useId, useState } from 'react';
import { createReview, getBookingReviews } from '../../api/reviews.js';
import { useAsync } from '../../hooks/useAsync.js';
import { formatDateTime } from '../../utils/format.js';
import FormMessage from '../FormMessage.jsx';
import { inputClass } from '../form/TextField.jsx';
import { RatingInput, StarRow } from './Stars.jsx';

const SUBJECTS = {
  equipment: { title: 'The equipment', prompt: 'How was the equipment itself?', placeholder: 'Condition, whether it worked, accessories…' },
  owner: { title: 'The owner', prompt: 'How was renting from the owner?', placeholder: 'Communication, punctuality at pickup and return…' },
};

function ReviewForm({ bookingId, subject, onSaved }) {
  const commentId = useId();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [ratingError, setRatingError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (!rating) return setRatingError('Choose a rating from 1 to 5.');
    setRatingError(null);
    setBusy(true);
    setError(null);
    try {
      onSaved(await createReview(bookingId, { subject, rating, comment: comment.trim() || undefined }));
    } catch (requestError) {
      setError(requestError);
      if (requestError.code === 'REVIEW_EXISTS') onSaved(null);
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <RatingInput value={rating} onChange={setRating} legend={SUBJECTS[subject].prompt} error={ratingError ?? error?.details?.find((d) => d.field === 'rating')?.message} disabled={busy} />
      <div>
        <label htmlFor={commentId} className="block text-sm font-medium">Review (optional)</label>
        <textarea id={commentId} rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} disabled={busy}
          placeholder={SUBJECTS[subject].placeholder} className={`${inputClass} border-line text-sm`} />
        <p className="mt-1 text-xs text-sage">Shown publicly with your first name and last initial. {comment.length}/2000</p>
      </div>
      {error && !error.details && <FormMessage tone="error">{error.message}</FormMessage>}
      <button type="submit" disabled={busy} className="rounded bg-forest px-4 py-2 text-sm font-medium text-on-primary hover:bg-forest-dark disabled:opacity-50">
        {busy ? 'Publishing…' : 'Publish review'}
      </button>
      <p className="text-xs text-sage">A published review cannot be edited or deleted.</p>
    </form>
  );
}

function ReviewCard({ review }) {
  return (
    <div className="text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <StarRow value={review.rating} />
        <span className="font-medium">{review.rating} of 5</span>
        {review.status === 'hidden' && <span className="border border-warn px-1 text-[11px] uppercase tracking-wide text-warn">Hidden by a moderator</span>}
      </p>
      <p className="mt-0.5 text-xs text-sage">By {review.reviewer.publicName} · {formatDateTime(review.createdAt)}</p>
      {review.comment ? <p className="mt-1 whitespace-pre-line">{review.comment}</p> : <p className="mt-1 text-sage">No written review.</p>}
      {review.moderation && (
        <p className="mt-1 border-l-2 border-warn pl-2 text-xs text-warn">
          Not shown publicly or counted in ratings since {formatDateTime(review.moderation.hiddenAt)}. Reason: {review.moderation.reason}
        </p>
      )}
    </div>
  );
}

export default function BookingReviewPanel({ bookingId, bookingStatus }) {
  const { status, data, error, reload } = useAsync((signal) => getBookingReviews(bookingId, { signal }), [bookingId, bookingStatus]);
  const [message, setMessage] = useState(null);

  if (status === 'loading' && !data) return <p role="status" className="text-sm text-sage">Loading reviews…</p>;
  if (error && !data) {
    return (
      <div role="alert" className="text-sm">
        <p className="text-danger">Reviews could not be loaded. {error.message}</p>
        <button type="button" onClick={reload} className="mt-1 font-medium text-forest underline underline-offset-4">Try again</button>
      </div>
    );
  }
  // Nothing to show before a rental is completed, unless reviews already exist.
  if (data.bookingStatus !== 'completed' && data.reviews.length === 0) return null;

  const isRenter = data.viewerRole === 'renter';

  return (
    <section aria-labelledby="reviews-heading">
      <h2 id="reviews-heading" className="font-semibold">Reviews</h2>
      <p className="mt-1 text-xs text-sage">
        {isRenter
          ? 'Only renters who completed a rental can review. Rate the equipment and the owner separately; each can be reviewed once.'
          : 'Written by the renter after the rental was completed. Reviews cannot be edited; moderators can hide inappropriate ones.'}
      </p>
      <div className="mt-2"><FormMessage tone={message?.tone}>{message?.text}</FormMessage></div>
      <div className="mt-3 grid gap-6 sm:grid-cols-2">
        {['equipment', 'owner'].map((subject) => {
          const written = data.reviews.find((r) => r.subject === subject);
          const eligibility = data.eligibility[subject];
          return (
            <div key={subject} className="border-t border-line pt-3">
              <h3 className="text-sm font-semibold">{SUBJECTS[subject].title}</h3>
              <div className="mt-2">
                {written ? (
                  <ReviewCard review={written} />
                ) : isRenter && eligibility.canReview ? (
                  <ReviewForm bookingId={bookingId} subject={subject} onSaved={(saved) => {
                    reload();
                    if (saved) setMessage({ tone: 'success', text: `Thank you. Your review of ${subject === 'owner' ? 'the owner' : 'the equipment'} is published.` });
                  }} />
                ) : (
                  <p className="text-sm text-sage">{isRenter ? eligibility.reason : 'Not reviewed.'}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {isRenter && data.reviewWindowClosesAt && (data.eligibility.equipment.canReview || data.eligibility.owner.canReview) && (
        <p className="mt-3 text-xs text-sage">You can review this rental until {formatDateTime(data.reviewWindowClosesAt)}.</p>
      )}
    </section>
  );
}
