// Labelled input with optional hint and an inline error tied to the field for screen readers.
// inputClass is the single field style of the design system (44 px high, 12 px radius, soft
// focus ring); pages that build their own inputs reuse it.
import { AlertCircle } from 'lucide-react';

export const inputClass =
  'mt-1 block w-full rounded-field border bg-surface px-3.5 py-2.5 text-ink placeholder:text-sage/70 transition-colors ' +
  'focus:border-forest focus:outline-none focus:ring-4 focus:ring-forest/15 disabled:bg-surface-raised disabled:text-sage';

export function fieldDescription(id, { hint, error }) {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
}

export function FieldMessages({ id, hint, error }) {
  return (
    <>
      {hint && !error && <p id={`${id}-hint`} className="mt-1.5 text-xs text-sage">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 flex items-start gap-1.5 text-sm text-danger">
          <AlertCircle aria-hidden="true" size={15} className="mt-0.5 shrink-0" />{error}
        </p>
      )}
    </>
  );
}

export default function TextField({ id, label, hint, error, multiline = false, className = '', ...inputProps }) {
  const Component = multiline ? 'textarea' : 'input';
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <Component
        id={id}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={fieldDescription(id, { hint: !error && hint, error })}
        className={`${inputClass} ${error ? 'border-danger' : 'border-line'}`}
        {...inputProps}
      />
      <FieldMessages id={id} hint={hint} error={error} />
    </div>
  );
}
