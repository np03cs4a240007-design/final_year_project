// Reviews on a listing page: the equipment's average with its 1-5 distribution, and the
// published reviews, newest first. Everything shown comes from stored reviews of completed
// rentals; with none, the section says so plainly.
import { useState } from 'react';
import { getListingReviews } from '../../api/reviews.js';
import { useAsync } from '../../hooks/useAsync.js';
import { formatInstantDate } from '../../utils/format.js';
import { RatingSummary, StarRow } from './Stars.jsx';

const SUBJECT_LABELS = { equipment: 'Equipment', owner: 'Owner' };

function Distribution({ rating }) {
  return (
    <dl className="mt-2 space-y-1 text-xs">
      {[5, 4, 3, 2, 1].map((stars) => {
        const n = rating.distribution[stars];
        const share = rating.count ? (n / rating.count) * 100 : 0;
        return (
          <div key={stars} className="grid grid-cols-[3.5rem_1fr_2rem] items-center gap-2">
            <dt className="text-sage">{stars} star{stars === 1 ? '' : 's'}</dt>
            <dd className="h-2 overflow-hidden rounded bg-forest-tint" aria-hidden="true"><div className="h-full bg-forest" style={{ width: `${share}%` }} /></dd>
            <dd className="text-right tabular-nums text-sage">{n}</dd>
          </div>
        );
      })}
    </dl>
  );
}

export default function ListingReviews({ equipmentId }) {
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const { status, data, error, reload } = useAsync(async (signal) => {
    const result = await getListingReviews(equipmentId, { page, signal });
    setItems((previous) => (page === 1 ? result.items : [...previous, ...result.items]));
    return result;
  }, [equipmentId, page]);

  if (status === 'loading' && !data) return <p role="status" className="text-sm text-sage">Loading reviews…</p>;
  if (error && !data) {
    return (
      <div role="alert" className="text-sm">
        <p className="text-danger">Reviews could not be loaded. {error.message}</p>
        <button type="button" onClick={reload} className="mt-1 font-medium text-forest underline underline-offset-4">Try again</button>
      </div>
    );
  }

  const rating = data.equipmentRating;
  return (
    <section aria-labelledby="listing-reviews-heading">
      <h2 id="listing-reviews-heading" className="font-semibold">Reviews</h2>
      <p className="mt-1 text-xs text-sage">From renters who completed a rental of this item through EquipShare.</p>

      {rating.count === 0 ? (
        <div className="mt-3 border border-dashed border-line p-4 text-sm">
          <p className="font-medium">No reviews yet</p>
          <p className="mt-1 text-sage">This item has not been reviewed. Reviews appear here after renters complete a rental and choose to rate it.</p>
        </div>
      ) : (
        <div className="mt-3 max-w-xs">
          <p className="text-3xl font-semibold">{rating.average}<span className="text-base font-normal text-sage"> / 5</span></p>
          <StarRow value={Number(rating.average)} size={18} />
          <p className="text-sm text-sage">{rating.count} equipment review{rating.count === 1 ? '' : 's'}</p>
          <Distribution rating={rating} />
        </div>
      )}

      {items.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {items.map((review) => (
            <li key={review.id} className="py-3 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <StarRow value={review.rating} />
                <span className="font-medium">{review.rating} of 5</span>
                <span className="border border-line px-1 text-[11px] uppercase tracking-wide text-sage">{SUBJECT_LABELS[review.subject]}</span>
              </p>
              <p className="mt-0.5 text-xs text-sage">{review.reviewer.publicName} · rented {formatInstantDate(review.rentalStartedAt)} · reviewed {formatInstantDate(review.createdAt)}</p>
              {review.comment && <p className="mt-1 whitespace-pre-line">{review.comment}</p>}
            </li>
          ))}
        </ul>
      )}
      {data.page < data.totalPages && (
        <button type="button" onClick={() => setPage((p) => p + 1)} disabled={status === 'loading'}
          className="mt-3 text-sm font-medium text-forest underline underline-offset-4 disabled:opacity-50">
          {status === 'loading' ? 'Loading…' : 'Show more reviews'}
        </button>
      )}
      {data.hiddenCount > 0 && (
        <p className="mt-3 text-xs text-sage">
          {data.hiddenCount} review{data.hiddenCount === 1 ? ' was' : 's were'} hidden by EquipShare moderators for breaking the content rules and {data.hiddenCount === 1 ? 'is' : 'are'} not counted above.
        </p>
      )}
      <p className="mt-3 text-sm">Owner, across all listings: <RatingSummary rating={data.ownerRating} emptyText="no owner reviews yet" /></p>
    </section>
  );
}
