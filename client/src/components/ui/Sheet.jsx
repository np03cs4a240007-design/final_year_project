// A panel over the page, built on the native <dialog> (focus is kept inside, Escape closes,
// focus returns to the opener). On phones it rises from the bottom and can fill the screen;
// on wider screens it is a centred panel.
import { X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';

export default function Sheet({ open, title, onClose, children, footer }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === ref.current) onClose(); }}
      className="glass m-0 mt-auto max-h-[92dvh] w-full max-w-none rounded-t-dialog border p-0 text-ink shadow-overlay backdrop:bg-black/45 sm:m-auto sm:max-w-lg sm:rounded-dialog"
    >
      {open && (
        <div className="flex max-h-[92dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 id={titleId} className="font-semibold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded text-sage hover:bg-surface-raised hover:text-ink">
              <X aria-hidden="true" size={20} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">{children}</div>
          {footer && <div className="border-t border-line px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
