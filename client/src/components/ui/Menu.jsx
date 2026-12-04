// A small dropdown menu: a button that opens a list of actions or links.
// Keyboard: Enter/Space/ArrowDown open it and focus the first item, arrow keys move,
// Escape closes and returns focus to the button. Clicking outside closes it.
import { useEffect, useId, useRef, useState } from 'react';

export default function Menu({ label, button, align = 'right', children, className = '' }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);

  const items = () => [...(listRef.current?.querySelectorAll('[role="menuitem"], [role="menuitemradio"]') ?? [])];

  useEffect(() => {
    if (!open) return undefined;
    items()[0]?.focus();
    const onPointer = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  function onKeyDown(event) {
    const list = items();
    const index = list.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      setOpen(false);
      buttonRef.current?.focus();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      list[(index + 1) % list.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      list[(index - 1 + list.length) % list.length]?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div ref={rootRef} className={`relative ${className}`} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true); } }}
        className="inline-flex min-h-10 items-center gap-2 rounded px-2 text-sm text-ink hover:bg-surface-raised"
      >
        {button}
      </button>
      {open && (
        <div
          ref={listRef}
          id={id}
          role="menu"
          aria-label={label}
          // Clicking an item (link or action) closes the menu.
          onClick={(event) => { if (event.target.closest('[role^="menuitem"]')) setOpen(false); }}
          className={`glass absolute top-full z-50 mt-2 min-w-56 rounded-card border py-1.5 shadow-overlay ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export const menuItemClass = 'mx-1.5 flex w-[calc(100%-0.75rem)] items-center gap-3 rounded-control px-2.5 py-2.5 text-left text-sm text-ink transition-colors hover:bg-ink/5 focus-visible:bg-ink/5 focus-visible:outline-none';
