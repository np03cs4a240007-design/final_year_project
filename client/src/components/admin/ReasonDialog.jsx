// A confirmation for sensitive administrative actions that requires a written reason,
// which the server stores in the audit log. Errors from the server are shown in place.
import { useEffect, useId, useState } from 'react';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { inputClass } from '../form/TextField.jsx';

export default function ReasonDialog({ open, title, confirmLabel, tone = 'danger', reasonLabel = 'Reason (recorded in the audit log)', onConfirm, onClose, children }) {
  const id = useId();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) { setReason(''); setError(null); }
  }, [open]);

  async function confirm() {
    if (reason.trim().length < 5) return setError('Give a reason of at least 5 characters. It is recorded in the audit log.');
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  return (
    <ConfirmDialog open={open} title={title} confirmLabel={confirmLabel} tone={tone} busy={busy} error={error} onConfirm={confirm} onCancel={onClose}>
      {children}
      <label htmlFor={id} className="mt-2 block text-sm font-medium text-ink">{reasonLabel}</label>
      <textarea id={id} rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className={`${inputClass} border-line text-sm`} />
    </ConfirmDialog>
  );
}
