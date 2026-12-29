export default function Pagination({ page, totalPages, onChange }) {
  if (totalPages <= 1) return null;
  const buttonClass = 'rounded border border-line px-3 py-1.5 text-sm hover:border-sage disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 border-t border-line pt-4">
      <button type="button" className={buttonClass} disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </button>
      <span className="text-sm text-sage">
        Page {page} of {totalPages}
      </span>
      <button type="button" className={buttonClass} disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Next
      </button>
    </nav>
  );
}
