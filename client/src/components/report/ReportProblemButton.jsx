// "Report a problem" for renters and owners: about a booking, a listing or the other party.
// The server checks the relationship; this only collects the category and description.
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { fileReport } from '../../api/reports.js';
import { REPORT_CATEGORY_LABELS } from '../../utils/admin.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { inputClass } from '../form/TextField.jsx';

// targets: [{ targetType, targetId, label }] the reporter may choose between.
export default function ReportProblemButton({ targets, defaultCategory = 'other', buttonLabel = 'Report a problem' }) {
  const ids = { target: useId(), category: useId(), description: useId() };
  const [open, setOpen] = useState(false);
  const [targetIndex, setTargetIndex] = useState(0);
  const [category, setCategory] = useState(defaultCategory);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [filed, setFiled] = useState(null);

  useEffect(() => {
    if (open) { setError(null); setFiled(null); }
  }, [open]);

  async function submit() {
    if (filed) return setOpen(false);
    if (description.trim().length < 20) return setError('Describe what happened in at least 20 characters, with dates and details an administrator can check.');
    setBusy(true);
    setError(null);
    try {
      const target = targets[targetIndex];
      setFiled(await fileReport({ targetType: target.targetType, targetId: target.targetId, category, description: description.trim() }));
      setDescription('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-sm text-sage underline underline-offset-2 hover:text-ink">{buttonLabel}</button>
      <ConfirmDialog open={open} title={filed ? 'Report sent' : 'Report a problem'} confirmLabel={filed ? 'Close' : 'Send report'} cancelLabel={filed ? 'Done' : 'Cancel'}
        tone="primary" busy={busy} error={error} onConfirm={submit} onCancel={() => setOpen(false)}>
        {filed ? (
          <p>An EquipShare administrator will review report #{filed.id}. You can follow its status under <Link to="/reports" className="underline">My reports</Link>.
            Reports are not decided automatically.</p>
        ) : (
          <div className="space-y-3">
            <p>Reports go to EquipShare administrators only. Describe what happened factually; the other person is not shown your report.</p>
            {targets.length > 1 && (
              <div>
                <label htmlFor={ids.target} className="block text-sm font-medium text-ink">About</label>
                <select id={ids.target} value={targetIndex} onChange={(e) => setTargetIndex(Number(e.target.value))} className={`${inputClass} border-line text-sm`}>
                  {targets.map((target, index) => <option key={`${target.targetType}-${target.targetId}`} value={index}>{target.label}</option>)}
                </select>
              </div>
            )}
            <div>
              <label htmlFor={ids.category} className="block text-sm font-medium text-ink">Kind of problem</label>
              <select id={ids.category} value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputClass} border-line text-sm`}>
                {Object.entries(REPORT_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={ids.description} className="block text-sm font-medium text-ink">What happened</label>
              <textarea id={ids.description} rows={5} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)}
                className={`${inputClass} border-line text-sm`} placeholder="Dates, what you saw, and what you would like an administrator to check." />
            </div>
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
