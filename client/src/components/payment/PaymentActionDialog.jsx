// Form for one payment or deposit action. Amounts are pre-filled with the agreed amount but
// checked again by the server, which also decides whether the step is allowed at all.
import { useEffect, useId, useState } from 'react';
import { recordPaymentAction } from '../../api/payments.js';
import { formatNPR } from '../../utils/format.js';
import {
  ACTION_LABELS, CLAIM_REASON_LABELS, COMPONENT_LABELS, DISPUTE_OUTCOME_LABELS, METHOD_LABELS, MONEY_ACTIONS, NOTE_REQUIRED_ACTIONS,
} from '../../utils/payment.js';
import { toPaisaClient } from '../../utils/paymentMath.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { inputClass } from '../form/TextField.jsx';

const MONEY = /^\d{1,8}(\.\d{1,2})?$/;
const DEDUCTION_ACTIONS = new Set(['propose_deduction', 'decide_claim']);

function initialValues(record) {
  return {
    amount: String(Number(record.amount)),
    deductionAmount: '',
    outcome: 'succeeded',
    claimReason: 'damage',
    disputeOutcome: '',
    method: 'cash',
    methodDetail: '',
    reference: '',
    mode: 'manual',
    note: '',
  };
}

const NOTE_LABELS = {
  open_claim: 'What is damaged or missing',
  propose_deduction: 'Why this amount (e.g. a repair quote)',
  decide_claim: 'Decision and reasons (shown to both parties)',
  withdraw_claim: 'Why the claim is withdrawn',
  resolve_dispute: 'Decision and reasons (shown to both parties)',
};

export default function PaymentActionDialog({ action, record, ledger, onDone, onClose }) {
  const id = useId();
  const [values, setValues] = useState(() => initialValues(record));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setValues(initialValues(record));
    setErrors({});
    setFormError(null);
  }, [action, record]);

  const isMoney = MONEY_ACTIONS.has(action);
  const isDeduction = DEDUCTION_ACTIONS.has(action);
  const isAdmin = ledger.viewerRole === 'admin';
  const openClaim = record.claims?.find((claim) => claim.status === 'open');
  const pendingRefund = record.refunds?.find((refund) => refund.status === 'pending');
  const failing = action === 'complete_refund' && values.outcome === 'failed';
  const noteRequired = NOTE_REQUIRED_ACTIONS.has(action) || isAdmin || failing;
  const manualRefundSuccess = action === 'complete_refund' && values.outcome === 'succeeded' && pendingRefund?.mode === 'manual';

  const set = (field) => (event) => {
    setValues((previous) => ({ ...previous, [field]: event.target.value }));
    setErrors((previous) => ({ ...previous, [field]: undefined }));
  };

  function validate() {
    const found = {};
    if (isMoney) {
      if (!MONEY.test(values.amount.trim())) found.amount = 'Enter the amount in rupees, e.g. 1500.';
      else if (toPaisaClient(values.amount) !== toPaisaClient(record.amount)) {
        found.amount = `Must be exactly ${formatNPR(record.amount)}, the agreed amount. Partial payments are not supported.`;
      }
    }
    if (isDeduction) {
      const value = values.deductionAmount.trim();
      const paisa = MONEY.test(value) ? toPaisaClient(value) : null;
      const min = action === 'decide_claim' ? 0 : 1;
      if (paisa === null || paisa < min) found.deductionAmount = action === 'decide_claim' ? 'Enter the amount kept (0 for none).' : 'Enter the amount to keep, e.g. 600.';
      else if (paisa > toPaisaClient(record.amount)) found.deductionAmount = `Cannot be more than the deposit of ${formatNPR(record.amount)}.`;
    }
    if (action === 'resolve_dispute' && !values.disputeOutcome) found.disputeOutcome = 'Choose a decision.';
    if (noteRequired && !values.note.trim()) {
      found.note = isAdmin && !NOTE_REQUIRED_ACTIONS.has(action) ? 'Administrators must add a note.' : failing ? 'Say why the refund failed.' : 'Add a short explanation.';
    }
    return found;
  }

  async function submit() {
    const found = validate();
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const body = { action };
    if (isMoney) {
      body.amount = values.amount.trim();
      body.mode = values.mode;
      body.method = values.method;
      if (values.methodDetail.trim()) body.methodDetail = values.methodDetail.trim();
      if (values.reference.trim()) body.reference = values.reference.trim();
    }
    if (action === 'complete_refund') {
      body.outcome = values.outcome;
      if (manualRefundSuccess) {
        body.method = values.method;
        if (values.methodDetail.trim()) body.methodDetail = values.methodDetail.trim();
      }
      if (values.outcome === 'succeeded' && values.reference.trim()) body.reference = values.reference.trim();
    }
    if (action === 'open_claim') body.claimReason = values.claimReason;
    if (action === 'resolve_dispute') body.disputeOutcome = values.disputeOutcome;
    if (isDeduction) body.deductionAmount = values.deductionAmount.trim();
    // The renter confirms the exact proposed amount, so a changed proposal is never accepted by accident.
    if (action === 'accept_deduction') body.deductionAmount = openClaim.proposedDeduction;
    if (values.note.trim()) body.note = values.note.trim();

    setBusy(true);
    setFormError(null);
    try {
      const updated = await recordPaymentAction(record.id, body);
      onDone(updated, action);
    } catch (error) {
      // Inputs are kept so the user only fixes what the server rejected.
      const fieldErrors = Object.fromEntries((error.details ?? []).filter((d) => d.field).map((d) => [d.field, d.message]));
      setErrors(fieldErrors);
      setFormError(error.message);
      if (error.status === 409) onDone(null, action);
    } finally {
      setBusy(false);
    }
  }

  const field = (name) => ({
    id: `${id}-${name}`,
    value: values[name],
    onChange: set(name),
    'aria-invalid': errors[name] ? 'true' : undefined,
    'aria-describedby': errors[name] ? `${id}-${name}-error` : undefined,
    className: `${inputClass} ${errors[name] ? 'border-danger' : 'border-line'} text-sm`,
  });
  const fieldError = (name) => errors[name] && <p id={`${id}-${name}-error`} className="mt-1 text-xs text-danger">{errors[name]}</p>;
  const label = (name, text) => <label htmlFor={`${id}-${name}`} className="block text-sm font-medium text-ink">{text}</label>;

  const isAcknowledgement = action === 'confirm_receipt' || action === 'dispute';
  const methodFields = (
    <div className="grid gap-2 sm:grid-cols-2">
      <div>
        {label('method', action === 'complete_refund' ? 'How it was returned' : 'How it was paid')}
        <select {...field('method')}>
          {Object.entries(METHOD_LABELS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
        {fieldError('method')}
      </div>
      <div>
        {label('methodDetail', 'Bank or wallet (optional)')}
        <input {...field('methodDetail')} maxLength={60} placeholder="e.g. eSewa, NIC Asia" />
        {fieldError('methodDetail')}
      </div>
    </div>
  );

  return (
    <ConfirmDialog
      open
      title={`${ACTION_LABELS[action]}: ${COMPONENT_LABELS[record.component].toLowerCase()}`}
      confirmLabel={isAcknowledgement || action === 'accept_deduction' ? ACTION_LABELS[action] : 'Save'}
      tone={['dispute', 'cancel', 'mark_failed', 'open_claim'].includes(action) || failing ? 'danger' : 'primary'}
      busy={busy}
      error={formError}
      onConfirm={submit}
      onCancel={onClose}
    >
      {!isAcknowledgement && (
        <p className="border-l-2 border-warn pl-2 text-xs text-warn">
          EquipShare does not move money. You are recording something that happens outside EquipShare. Never enter card numbers, PINs or passwords.
        </p>
      )}

      {action === 'confirm_receipt' && <p>Confirm that this outcome is correct. For example, that you received the money back.</p>}
      {action === 'dispute' && <p>Say what is wrong. The record stays as it is, and an EquipShare administrator can review the dispute.</p>}

      {action === 'release_deposit' && (
        <p>
          Starts the refund of <strong>{formatNPR(record.refundableAmount)}</strong>
          {Number(record.agreedDeduction) > 0 && <> (the deposit of {formatNPR(record.amount)} minus the authorised {formatNPR(record.agreedDeduction)})</>}.
          {record.recordingMode === 'simulated'
            ? ' This deposit was recorded as a simulation, so the refund is a simulated test transaction: no money moves.'
            : ' Return the money to the renter outside EquipShare, then record the result.'}
        </p>
      )}

      {action === 'complete_refund' && pendingRefund && (
        <>
          <p>Refund of {formatNPR(pendingRefund.amount)}{pendingRefund.mode === 'simulated' && <strong> (simulation: choose the simulated provider result; test data only)</strong>}.</p>
          <fieldset>
            <legend className="text-sm font-medium text-ink">Result</legend>
            {['succeeded', 'failed'].map((outcome) => (
              <label key={outcome} className="mt-1 flex gap-2 text-sm text-ink">
                <input type="radio" name={`${id}-outcome`} value={outcome} checked={values.outcome === outcome} onChange={set('outcome')} className="accent-forest" />
                <span>{outcome === 'succeeded'
                  ? (pendingRefund.mode === 'simulated' ? 'Simulated: refund succeeded' : 'The renter has the money back')
                  : (pendingRefund.mode === 'simulated' ? 'Simulated: refund failed' : 'The refund failed (e.g. transfer returned)')}</span>
              </label>
            ))}
          </fieldset>
          {manualRefundSuccess && methodFields}
          {values.outcome === 'succeeded' && (
            <div>
              {label('reference', 'Transaction reference (optional)')}
              <input {...field('reference')} maxLength={64} placeholder={pendingRefund.mode === 'simulated' ? 'Left empty: a SIM- reference is generated' : 'e.g. TXN-77812'} />
              {fieldError('reference')}
            </div>
          )}
        </>
      )}

      {action === 'open_claim' && (
        <>
          <p>The deposit stays held and goes under review. Nothing is deducted until the renter agrees to an amount or an administrator decides.</p>
          <div>
            {label('claimReason', 'Problem')}
            <select {...field('claimReason')}>
              {Object.entries(CLAIM_REASON_LABELS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </div>
        </>
      )}

      {action === 'accept_deduction' && openClaim && (
        <p>
          The owner proposes keeping <strong>{formatNPR(openClaim.proposedDeduction)}</strong> of your {formatNPR(record.amount)} deposit:
          “{openClaim.proposalNote}”. If you accept, {formatNPR(Number(record.amount) - Number(openClaim.proposedDeduction))} is refunded to you.
          If you do not agree, leave the claim open; an EquipShare administrator can decide.
        </p>
      )}

      {action === 'resolve_dispute' && (
        <>
          <p>
            Records your decision on the renter’s dispute. The amount, status and history of this record do not change:
            if the renter is right, the person who handled the money must correct it, or open a claim where it applies.
          </p>
          <fieldset aria-describedby={errors.disputeOutcome ? `${id}-disputeOutcome-error` : undefined}>
            <legend className="text-sm font-medium text-ink">Decision</legend>
            {Object.entries(DISPUTE_OUTCOME_LABELS).map(([value, text]) => (
              <label key={value} className="mt-1 flex gap-2 text-sm text-ink">
                <input type="radio" name={`${id}-disputeOutcome`} value={value} checked={values.disputeOutcome === value} onChange={set('disputeOutcome')} className="accent-forest" />
                <span>{text}</span>
              </label>
            ))}
            {fieldError('disputeOutcome')}
          </fieldset>
        </>
      )}

      {action === 'withdraw_claim' && <p>The claim closes with nothing deducted, and the full deposit can be refunded.</p>}

      {isDeduction && (
        <div>
          {label('deductionAmount', action === 'decide_claim' ? 'Amount kept from the deposit (Rs.)' : 'Amount you propose to keep (Rs.)')}
          <input inputMode="decimal" {...field('deductionAmount')} placeholder={`0 to ${Number(record.amount)}`} />
          {fieldError('deductionAmount')}
          {action === 'decide_claim' && <p className="mt-1 text-xs text-sage">This is the authorised total. The rest is refunded to the renter; keeping all of it closes the deposit.</p>}
          {action === 'propose_deduction' && <p className="mt-1 text-xs text-sage">The renter must accept this exact amount. Nothing is kept until they do or an administrator decides.</p>}
        </div>
      )}

      {isMoney && (
        <>
          <div>
            {label('amount', 'Amount (Rs.)')}
            <input inputMode="decimal" {...field('amount')} />
            <p className="mt-1 text-xs">Agreed amount: {formatNPR(record.amount)}</p>
            {fieldError('amount')}
          </div>
          {methodFields}
          <div>
            {label('reference', 'Receipt or transaction reference (optional)')}
            <input {...field('reference')} maxLength={64} placeholder="e.g. RCPT-0042" />
            {fieldError('reference')}
          </div>
          <fieldset>
            <legend className="text-sm font-medium text-ink">Type of record</legend>
            <label className="mt-1 flex gap-2 text-sm text-ink">
              <input type="radio" name={`${id}-mode`} value="manual" checked={values.mode === 'manual'} onChange={set('mode')} className="accent-forest" />
              <span>Manual record: the money was actually handed over or transferred outside EquipShare.</span>
            </label>
            {ledger.simulationEnabled && (
              <label className="mt-1 flex gap-2 text-sm text-ink">
                <input type="radio" name={`${id}-mode`} value="simulated" checked={values.mode === 'simulated'} onChange={set('mode')} className="accent-forest" />
                <span>Simulated: for a demonstration only. No money moved.</span>
              </label>
            )}
            {fieldError('mode')}
          </fieldset>
        </>
      )}

      <div>
        {label('note', `${NOTE_LABELS[action] ?? (failing ? 'Why the refund failed' : 'Note')}${noteRequired ? '' : ' (optional)'}`)}
        <textarea rows={3} maxLength={500} {...field('note')} />
        {fieldError('note')}
      </div>
    </ConfirmDialog>
  );
}
