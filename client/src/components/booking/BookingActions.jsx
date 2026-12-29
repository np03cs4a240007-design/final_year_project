// Shows only the actions the server says this viewer may take (booking.allowedActions),
// each behind a confirmation. The server enforces the same rules again on submit.
import { useId, useState } from 'react';
import { decideBooking } from '../../api/bookings.js';
import { formatWhen } from '../../utils/booking.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { inputClass } from '../form/TextField.jsx';

const COPY = {
  approve: {
    button: 'Approve',
    title: 'Approve this request?',
    confirm: 'Approve request',
    field: 'note',
    fieldLabel: 'Note to the renter (optional)',
    tone: 'primary',
  },
  reject: {
    button: 'Decline',
    title: 'Decline this request?',
    confirm: 'Decline request',
    field: 'reason',
    fieldLabel: 'Reason (optional, shown to the renter)',
    tone: 'danger',
  },
  cancel: {
    button: 'Cancel booking',
    title: 'Cancel this booking?',
    confirm: 'Cancel booking',
    field: 'reason',
    fieldLabel: 'Reason',
    tone: 'danger',
  },
};

export default function BookingActions({ booking, onChanged, compact = false }) {
  const [open, setOpen] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const textId = useId();

  if (booking.allowedActions.length === 0) return null;

  const reasonRequired = open === 'cancel' && booking.viewerRole !== 'renter';

  async function confirm() {
    if (reasonRequired && !text.trim()) {
      setError('Give a reason. The renter will see it.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await decideBooking(booking.id, open, text.trim() ? { [COPY[open].field]: text.trim() } : {});
      setOpen(null);
      onChanged(updated, open);
    } catch (requestError) {
      setError(requestError.message);
      // The booking changed underneath us (expired, conflict, already decided): refresh it.
      if (requestError.status === 409) onChanged(null, open);
    } finally {
      setBusy(false);
    }
  }

  const buttonBase = compact ? 'px-3 py-1 text-sm' : 'px-4 py-2';
  const styles = {
    approve: `rounded bg-forest font-medium text-on-primary hover:bg-forest-dark ${buttonBase}`,
    reject: `rounded border border-line font-medium text-ink hover:border-sage ${buttonBase}`,
    cancel: `rounded border border-line font-medium text-danger hover:border-danger ${buttonBase}`,
  };

  return (
    <div className="flex flex-wrap gap-2">
      {booking.allowedActions.map((action) => (
        <button key={action} type="button" className={styles[action]}
          onClick={() => { setOpen(action); setText(''); setError(null); }}>
          {COPY[action].button}
        </button>
      ))}

      {/* Kept mounted so closing returns focus to the button that opened it. */}
      <ConfirmDialog
        open={Boolean(open)}
        title={open ? COPY[open].title : ''}
        confirmLabel={open ? COPY[open].confirm : ''}
        tone={open ? COPY[open].tone : 'primary'}
        busy={busy}
        error={error}
        onConfirm={confirm}
        onCancel={() => setOpen(null)}
      >
        {open && (<>
          <p>
            {booking.equipment.title}, {formatWhen(booking.startAt)} – {formatWhen(booking.endAt)} ({booking.reference}).
          </p>
          {open === 'approve' && <p>The dates will be reserved for this renter, and your contact details will be shared with them.</p>}
          {open === 'reject' && <p>The dates become free for other renters again.</p>}
          {open === 'cancel' && booking.viewerRole === 'renter' && booking.status === 'approved' && (
            <p>You can cancel a confirmed booking until {formatWhen(booking.cancellationDeadline)}.</p>
          )}
          {open === 'cancel' && booking.viewerRole === 'owner' && (new Date(booking.endAt) <= new Date()
            ? <p>The rental period ended without a verified pickup. Closing it marks the booking cancelled; any payment already recorded stays so you can record a refund.</p>
            : <p>The renter will be told the reason. Cancelling confirmed bookings affects renters, so please use it only when necessary.</p>)}
          <label htmlFor={textId} className="mt-2 block text-sm font-medium text-ink">
            {COPY[open].fieldLabel}{open === 'cancel' && !reasonRequired ? ' (optional)' : ''}
          </label>
          <textarea id={textId} rows={3} maxLength={1000} value={text} onChange={(event) => setText(event.target.value)}
            className={`${inputClass} border-line text-sm`} />
        </>)}
      </ConfirmDialog>
    </div>
  );
}
