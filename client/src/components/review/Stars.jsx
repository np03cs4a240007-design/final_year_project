// Star display and input. Stars are drawn as SVG (no emoji). Displays only real values:
// a rating summary without reviews shows "No reviews yet", never an empty or default score.
import { useId } from 'react';

const STAR_PATH = 'M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L10 14.8l-5.2 2.8 1-5.8L1.5 7.7l5.9-.8z';

function Star({ fill, size }) {
  const id = useId();
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id={id}>
          <stop offset={`${fill * 100}%`} stopColor="currentColor" />
          <stop offset={`${fill * 100}%`} stopColor="transparent" />
        </linearGradient>
      </defs>
      <path d={STAR_PATH} fill={`url(#${id})`} stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

// value: number 0-5 (fractions shown as partly filled stars).
export function StarRow({ value, size = 16 }) {
  return (
    <span className="inline-flex text-forest">
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} fill={Math.max(0, Math.min(1, value - (n - 1)))} size={size} />)}
    </span>
  );
}

// "4.3 out of 5 · 12 reviews", or "No reviews yet".
export function RatingSummary({ rating, emptyText = 'No reviews yet', size = 16, className = '' }) {
  if (!rating || rating.count === 0 || rating.average === null) {
    return <span className={`text-sm text-sage ${className}`}>{emptyText}</span>;
  }
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm ${className}`}>
      <StarRow value={Number(rating.average)} size={size} />
      <span className="font-medium">{rating.average}</span>
      <span className="sr-only">out of 5</span>
      <span className="text-sage">· {rating.count} review{rating.count === 1 ? '' : 's'}</span>
    </span>
  );
}

const LABELS = { 1: 'Poor', 2: 'Below expectations', 3: 'Okay', 4: 'Good', 5: 'Excellent' };

// A 1-5 radio group drawn as stars, usable with keyboard and screen readers.
export function RatingInput({ value, onChange, legend, error, disabled }) {
  const name = useId();
  return (
    <fieldset aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-1 flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={`cursor-pointer rounded p-0.5 text-forest focus-within:ring-2 focus-within:ring-forest ${disabled ? 'opacity-50' : ''}`}>
            <input type="radio" name={name} value={n} checked={value === n} onChange={() => onChange(n)} disabled={disabled} className="sr-only" />
            <Star fill={value >= n ? 1 : 0} size={28} />
            <span className="sr-only">{n} star{n === 1 ? '' : 's'}: {LABELS[n]}</span>
          </label>
        ))}
        <span className="ml-2 text-sm text-sage" aria-hidden="true">{value ? LABELS[value] : 'Choose 1 to 5 stars'}</span>
      </div>
      {error && <p id={`${name}-error`} className="mt-1 text-sm text-danger">{error}</p>}
    </fieldset>
  );
}
