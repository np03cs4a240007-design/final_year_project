// Confirmation for consequential actions, built on the native <dialog> element,
// which traps focus, closes on Escape and returns focus to the trigger.
import { useEffect, useId, useRef } from 'react';

export default function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  busy = false,
  error = null,
  onConfirm,
  onCancel,
}) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const confirmClass = tone === 'danger'
    ? 'bg-danger text-white hover:opacity-90'
    : 'bg-forest text-on-primary hover:bg-forest-dark';

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="glass w-[calc(100%-2rem)] max-w-md rounded-dialog border p-0 text-ink shadow-overlay backdrop:bg-black/45"
    >
      <div className="p-5">
        <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
        <div className="mt-2 space-y-2 text-sm text-sage">{children}</div>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded px-4 py-2 text-sm font-medium text-ink hover:bg-paper disabled:opacity-50"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={`rounded px-4 py-2 text-sm font-medium disabled:opacity-60 ${confirmClass}`}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
