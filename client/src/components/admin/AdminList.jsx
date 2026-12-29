// Building blocks shared by the admin list screens: filters kept in the URL (so a filtered
// view can be reloaded or shared), a search box, status tags, and the loading / empty /
// error states.
import { useEffect, useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TONE_CLASSES } from '../../utils/admin.js';
import { inputClass } from '../form/TextField.jsx';

// [filters, setFilter]: filters is a plain object from the query string (page as a number).
// Changing any filter other than the page goes back to page 1.
export function useUrlFilters(keys) {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(keys.map((key) => [key, params.get(key) ?? '']));
  filters.page = Math.max(1, Number(params.get('page')) || 1);
  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value === '' || value === undefined || value === null) next.delete(key); else next.set(key, String(value));
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: key !== 'page' });
  }
  return [filters, setFilter];
}

export function SearchBox({ value, onSearch, label, placeholder }) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <form role="search" className="flex min-w-0 flex-1 basis-full gap-2 sm:basis-72" onSubmit={(event) => { event.preventDefault(); onSearch(draft.trim()); }}>
      <label htmlFor={id} className="sr-only">{label}</label>
      <input id={id} type="search" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={placeholder} maxLength={100}
        className={`${inputClass.replace('mt-1 ', '')} min-w-0 border-line text-sm`} />
      <button type="submit" className="rounded border border-forest px-3 py-1.5 text-sm font-medium text-forest hover:bg-forest-tint">Search</button>
    </form>
  );
}

export function FilterSelect({ label, value, onChange, options }) {
  const id = useId();
  return (
    <div className="text-sm">
      <label htmlFor={id} className="sr-only">{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass.replace('mt-1 ', '')} border-line py-1.5 text-sm`}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  );
}

export function Tag({ tone = 'muted', children }) {
  return <span className={`inline-block border px-1.5 text-[11px] font-medium uppercase tracking-wide ${TONE_CLASSES[tone]}`}>{children}</span>;
}

// Loading, error and empty states for a list request from useAsync.
export function ListState({ status, data, error, onRetry, emptyText, children }) {
  if (status === 'loading' && !data) return <p role="status" className="mt-6 text-sage">Loading…</p>;
  if (error && !data) {
    return (
      <div role="alert" className="mt-6 text-sm">
        <p className="text-danger">This list could not be loaded. {error.message}</p>
        <button type="button" onClick={onRetry} className="mt-1 font-medium text-forest underline underline-offset-4">Try again</button>
      </div>
    );
  }
  if (data.items.length === 0) return <p className="mt-6 border border-dashed border-line p-4 text-sm text-sage">{emptyText}</p>;
  return (
    <>
      <p className="mt-4 text-xs text-sage">{data.total} result{data.total === 1 ? '' : 's'}{data.totalPages > 1 ? ` · page ${data.page} of ${data.totalPages}` : ''}</p>
      {children}
    </>
  );
}

export function PageHeader({ title, children }) {
  return (
    <div className="mb-4">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
      {children && <p className="mt-1 max-w-3xl text-sm text-sage">{children}</p>}
    </div>
  );
}
