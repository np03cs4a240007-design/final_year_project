// Security deposit: claims, release and refunds (see migration 018 for the state diagram).
//
// RULES (all enforced here, under the booking and record row locks)
//   Release (refund) of a held deposit is allowed only when
//     - the return was verified by QR handover (booking returned/completed) AND the owner has
//       recorded the after-return condition report (the inspection), or
//     - the booking was cancelled (the equipment never left the owner).
//   A renter's wish to return, an approved booking whose period ended, or an item still out
//   never releases the deposit.
//
//   Damage or a missing item puts the deposit under review (a claim). This happens
//   automatically when an after-return condition report grades the item damaged or
//   unusable, or when the owner opens a claim. Nothing is deducted automatically. A
//   deduction needs an authorised decision:
//     - the renter accepts the owner's proposed amount (they must confirm the exact amount), or
//     - an administrator decides the amount (0 to the full deposit), with a note.
//   The owner may also withdraw the claim (no deduction). Every step is a payment_events row.
//
//   Refunds are transactions in deposit_refunds, in the mode the deposit was held in:
//     manual     the owner records returning the money (method required; reference optional)
//     simulated  a labelled test transaction: the outcome (succeeded / failed) is set
//                explicitly and the reference is marked SIM-. No money moves in either mode.
//   A refund stays 'pending' until its outcome is recorded. Only one refund can be pending
//   or succeeded per deposit (a database unique key backs the status checks), so refunds
//   cannot be duplicated; a failed refund can be initiated again.
import { randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { fromPaisa, toPaisa } from '../utils/money.js';
import { recordPaymentEvent } from './paymentEvents.js';

const STAFF = ['owner', 'admin'];
const REASON_WORDS = { damage: 'damage', missing_item: 'a missing item', other: 'another problem' };

export const DEPOSIT_ACTIONS = {
  release_deposit: { roles: STAFF, from: ['held', 'refund_failed'] },
  // The refund result is a confirmation that money moved (or did not): only the owner who
  // returns it records it. Administrators cannot fabricate it.
  complete_refund: { roles: ['owner'], from: ['refund_pending'] },
  open_claim: { roles: STAFF, from: ['held'], noteRequired: true },
  propose_deduction: { roles: ['owner'], from: ['under_review'], noteRequired: true },
  accept_deduction: { roles: ['renter'], from: ['under_review'] },
  decide_claim: { roles: ['admin'], from: ['under_review'], noteRequired: true },
  withdraw_claim: { roles: STAFF, from: ['under_review'], noteRequired: true },
};

function fieldError(field, message, code = 'VALIDATION_ERROR') {
  return new AppError(400, code, code === 'VALIDATION_ERROR' ? 'Some fields need attention.' : message, [{ field, message }]);
}

// ---------------------------------------------------------------- context

// Claims, refunds and the owner's inspection for one deposit record. With `lock`, rows are
// read with locking reads (the caller already holds the booking and record locks).
export async function depositContext(db, booking, record, { lock = false } = {}) {
  const lockSql = lock ? 'FOR UPDATE' : '';
  const [claims] = await db.query(`SELECT * FROM deposit_claims WHERE payment_record_id = ? ORDER BY id ${lockSql}`, [record.id]);
  const [refunds] = await db.query(`SELECT * FROM deposit_refunds WHERE payment_record_id = ? ORDER BY id ${lockSql}`, [record.id]);
  const [[inspection]] = await db.query(
    `SELECT id, condition_grade, created_at FROM condition_reports
      WHERE booking_id = ? AND stage = 'return' AND submitter_role = 'owner' ${lock ? 'FOR SHARE' : ''}`,
    [booking.id],
  );
  // A decision states the total amount kept; the latest agreed or decided claim applies.
  const decided = [...claims].reverse().find((claim) => claim.status === 'agreed' || claim.status === 'decided');
  const deductionPaisa = decided ? toPaisa(decided.deduction) : 0;
  return {
    claims,
    refunds,
    inspection: inspection ?? null,
    openClaim: claims.find((claim) => claim.status === 'open') ?? null,
    pendingRefund: refunds.find((refund) => refund.status === 'pending') ?? null,
    deductionPaisa,
  };
}

// Why the deposit cannot be released now, or null.
export function releaseBlocker(booking, ctx, now = Date.now()) {
  if (booking.status === 'cancelled') return null;
  if (booking.status === 'returned' || booking.status === 'completed') {
    if (!ctx.inspection) {
      return { code: 'INSPECTION_REQUIRED', message: 'The owner must record the condition after return before the deposit can be released. A verified return and an inspection are both required.' };
    }
    return null;
  }
  if (booking.status === 'active') {
    return { code: 'RETURN_NOT_VERIFIED', message: 'The equipment has not been returned yet. The deposit can be released after the return is verified by QR and the equipment inspected.' };
  }
  if (booking.status === 'approved' && booking.end_at.getTime() <= now) {
    return { code: 'BOOKING_STILL_OPEN', message: 'The rental period ended without a pickup. Close the booking as not collected first; the deposit can then be released.' };
  }
  return { code: 'RENTAL_NOT_ENDED', message: 'The deposit can be released after the equipment is returned and inspected, or if the booking is cancelled.' };
}

// Deposit workflow actions this viewer may take now (the server re-checks on submit).
export function allowedDepositActions(record, booking, role, ctx) {
  if (record.component !== 'security_deposit') return [];
  return Object.entries(DEPOSIT_ACTIONS)
    .filter(([name, def]) => {
      if (!def.roles.includes(role) || !def.from.includes(record.status)) return false;
      if (name === 'release_deposit') return !releaseBlocker(booking, ctx);
      if (name === 'accept_deduction') return Boolean(ctx.openClaim?.proposed_deduction);
      return true;
    })
    .map(([name]) => name);
}

export function mapDepositDetails(ctx, record, booking) {
  const blocker = record.component === 'security_deposit' && ['held', 'refund_failed'].includes(record.status) ? releaseBlocker(booking, ctx) : null;
  return {
    inspection: ctx.inspection ? { reportId: ctx.inspection.id, grade: ctx.inspection.condition_grade, at: ctx.inspection.created_at } : null,
    releaseBlocker: blocker,
    agreedDeduction: fromPaisa(ctx.deductionPaisa),
    refundableAmount: fromPaisa(toPaisa(record.amount) - ctx.deductionPaisa),
    claims: ctx.claims.map((claim) => ({
      id: claim.id,
      reason: claim.reason,
      description: claim.description,
      conditionReportId: claim.condition_report_id,
      openedBy: claim.opened_role,
      status: claim.status,
      proposedDeduction: claim.proposed_deduction,
      proposalNote: claim.proposal_note,
      proposedAt: claim.proposed_at,
      deduction: claim.deduction,
      resolution: claim.resolution,
      resolutionNote: claim.resolution_note,
      resolvedAt: claim.resolved_at,
      createdAt: claim.created_at,
    })),
    refunds: ctx.refunds.map((refund) => ({
      id: refund.id,
      amount: refund.amount,
      deduction: refund.deduction,
      mode: refund.mode,
      status: refund.status,
      method: refund.method,
      methodDetail: refund.method_detail,
      reference: refund.provider_reference,
      failureReason: refund.failure_reason,
      initiatedAt: refund.initiated_at,
      completedAt: refund.completed_at,
    })),
  };
}

// ---------------------------------------------------------------- claims from condition reports

// Called inside the condition-report transaction when an after-return report grades the
// item damaged or unusable: a held deposit goes under review. Never deducts anything.
export async function flagDepositForReview(conn, { bookingId, reportId, grade, notes, user, role }) {
  const [[record]] = await conn.query(
    "SELECT * FROM payment_records WHERE booking_id = ? AND component = 'security_deposit' FOR UPDATE", [bookingId],
  );
  if (!record || record.status !== 'held') return false;
  const description = `After-return condition report #${reportId} graded the equipment “${grade}”: ${notes}`.slice(0, 1000);
  await conn.query(
    `INSERT INTO deposit_claims (payment_record_id, booking_id, reason, description, condition_report_id, opened_by, opened_role, created_at)
     VALUES (?, ?, 'damage', ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
    [record.id, bookingId, description, reportId, user.id, role],
  );
  await conn.query("UPDATE payment_records SET status = 'under_review' WHERE id = ? AND status = 'held'", [record.id]);
  await recordPaymentEvent(conn, record, {
    action: 'claim_opened', fromStatus: 'held', toStatus: 'under_review', actorId: user.id, actorRole: role,
    note: `Damage reported in condition report #${reportId}. The deposit stays held until the claim is resolved.`,
  });
  return true;
}

// ---------------------------------------------------------------- actions

async function setStatus(conn, record, toStatus, extraSql = '', extraParams = []) {
  const [result] = await conn.query(
    `UPDATE payment_records SET status = ?${extraSql} WHERE id = ? AND status = ?`,
    [toStatus, ...extraParams, record.id, record.status],
  );
  if (result.affectedRows !== 1) throw new AppError(409, 'PAYMENT_CHANGED', 'This deposit was just changed by someone else. Refresh and try again.');
}

function moneyInput(value, field, label) {
  if (value === undefined) throw fieldError(field, `Enter ${label}.`);
  return toPaisa(value);
}

// Performs one deposit workflow action inside the caller's transaction (booking and record
// rows already locked; role already checked against DEPOSIT_ACTIONS[action].roles).
export async function performDepositAction(conn, user, role, booking, record, input) {
  const action = input.action;
  const definition = DEPOSIT_ACTIONS[action];
  if (record.component !== 'security_deposit') throw fieldError('action', 'This action only applies to the security deposit.');
  if (definition.noteRequired && !input.note) throw fieldError('note', 'Add a note explaining this step. It is kept in the deposit history.');
  if (!definition.from.includes(record.status)) {
    const duplicate = action === 'release_deposit' && ['refund_pending', 'returned', 'partially_retained'].includes(record.status);
    throw new AppError(409, duplicate ? 'REFUND_ALREADY_STARTED' : 'INVALID_PAYMENT_TRANSITION', duplicate
      ? (record.status === 'refund_pending' ? 'A refund of this deposit is already in progress.' : 'This deposit has already been refunded.')
      : `The deposit is ${record.status.replace('_', ' ')}, so this step is not possible now.`);
  }

  const ctx = await depositContext(conn, booking, record, { lock: true });
  const amountPaisa = toPaisa(record.amount);
  const event = { action, fromStatus: record.status, actorId: user.id, actorRole: role, note: input.note };

  if (action === 'release_deposit') {
    const blocker = releaseBlocker(booking, ctx);
    if (blocker) throw new AppError(409, blocker.code, blocker.message);
    if (record.recording_mode === 'simulated' && !env.paymentSimulationEnabled) {
      throw new AppError(409, 'SIMULATION_DISABLED', 'This deposit was recorded as a simulation, and simulations are turned off on this server.');
    }
    const refundPaisa = amountPaisa - ctx.deductionPaisa;
    if (refundPaisa <= 0) throw new AppError(409, 'NOTHING_TO_REFUND', 'The whole deposit was kept under an authorised decision, so there is nothing to refund.');
    try {
      await conn.query(
        `INSERT INTO deposit_refunds (payment_record_id, booking_id, amount, deduction, mode, initiated_by, initiated_at)
         VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
        [record.id, booking.id, fromPaisa(refundPaisa), fromPaisa(ctx.deductionPaisa), record.recording_mode, user.id],
      );
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'REFUND_ALREADY_STARTED', 'A refund of this deposit is already in progress or completed.');
      throw error;
    }
    await setStatus(conn, record, 'refund_pending');
    await recordPaymentEvent(conn, record, {
      ...event, toStatus: 'refund_pending', amount: fromPaisa(refundPaisa),
      retainedAmount: ctx.deductionPaisa ? fromPaisa(ctx.deductionPaisa) : null, mode: record.recording_mode,
      note: input.note ?? (record.recording_mode === 'simulated' ? 'Simulated refund started (test data, no money moves).' : 'Refund started: the owner returns the money outside EquipShare.'),
    });
    return;
  }

  if (action === 'complete_refund') {
    const refund = ctx.pendingRefund;
    if (!refund) throw new AppError(409, 'NO_PENDING_REFUND', 'There is no refund in progress for this deposit.');
    if (!input.outcome) throw fieldError('outcome', 'Say whether the refund succeeded or failed.');
    if (input.outcome === 'failed') {
      if (!input.note) throw fieldError('note', 'Say why the refund failed.');
      await conn.query(
        "UPDATE deposit_refunds SET status = 'failed', failure_reason = ?, completed_by = ?, completed_at = UTC_TIMESTAMP(3) WHERE id = ? AND status = 'pending'",
        [input.note, user.id, refund.id],
      );
      await setStatus(conn, record, 'refund_failed');
      await recordPaymentEvent(conn, record, { ...event, action: 'refund_failed', toStatus: 'refund_failed', amount: refund.amount, mode: refund.mode });
      return;
    }
    if (refund.mode === 'manual' && !input.method) throw fieldError('method', 'Choose how the deposit was returned.');
    const reference = input.reference ?? (refund.mode === 'simulated' ? `SIM-${randomBytes(4).toString('hex').toUpperCase()}` : null);
    await conn.query(
      `UPDATE deposit_refunds SET status = 'succeeded', method = ?, method_detail = ?, provider_reference = ?, completed_by = ?, completed_at = UTC_TIMESTAMP(3)
        WHERE id = ? AND status = 'pending'`,
      [input.method ?? null, input.methodDetail ?? null, reference, user.id, refund.id],
    );
    const deductionPaisa = toPaisa(refund.deduction);
    const toStatus = deductionPaisa > 0 ? 'partially_retained' : 'returned';
    await setStatus(conn, record, toStatus,
      ", retained_amount = ?, closed_at = UTC_TIMESTAMP(3), renter_acknowledgement = 'awaiting'", [deductionPaisa > 0 ? refund.deduction : null]);
    await recordPaymentEvent(conn, record, {
      ...event, action: 'refund_succeeded', toStatus, amount: refund.amount, retainedAmount: deductionPaisa > 0 ? refund.deduction : null,
      method: input.method, methodDetail: input.methodDetail, reference, mode: refund.mode,
    });
    return;
  }

  if (action === 'open_claim') {
    if (!input.claimReason) throw fieldError('claimReason', 'Choose damage, missing item or other.');
    await conn.query(
      `INSERT INTO deposit_claims (payment_record_id, booking_id, reason, description, opened_by, opened_role, created_at)
       VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
      [record.id, booking.id, input.claimReason, input.note, user.id, role],
    );
    await setStatus(conn, record, 'under_review');
    await recordPaymentEvent(conn, record, { ...event, toStatus: 'under_review', note: `Claim for ${REASON_WORDS[input.claimReason]}: ${input.note}` });
    return;
  }

  const claim = ctx.openClaim;
  if (!claim) throw new AppError(409, 'NO_OPEN_CLAIM', 'There is no open claim on this deposit.');

  if (action === 'propose_deduction') {
    const proposed = moneyInput(input.deductionAmount, 'deductionAmount', 'the amount to keep');
    if (proposed <= 0 || proposed > amountPaisa) throw fieldError('deductionAmount', `Propose an amount from Rs. 0.01 up to the deposit of Rs. ${record.amount}.`);
    await conn.query(
      'UPDATE deposit_claims SET proposed_deduction = ?, proposal_note = ?, proposed_by = ?, proposed_at = UTC_TIMESTAMP(3) WHERE id = ?',
      [fromPaisa(proposed), input.note, user.id, claim.id],
    );
    await recordPaymentEvent(conn, record, { ...event, toStatus: record.status, retainedAmount: fromPaisa(proposed) });
    return;
  }

  // The three ways a claim is resolved: renter agreement, administrator decision, withdrawal.
  let deductionPaisa = 0;
  let resolution;
  let claimStatus;
  if (action === 'accept_deduction') {
    if (!claim.proposed_deduction) throw new AppError(409, 'NO_PROPOSAL', 'The owner has not proposed an amount yet.');
    // The renter must name the amount they agree to, so a changed proposal is never accepted by accident.
    if (input.deductionAmount === undefined || toPaisa(input.deductionAmount) !== toPaisa(claim.proposed_deduction)) {
      throw new AppError(409, 'PROPOSAL_CHANGED', `The proposed amount is Rs. ${claim.proposed_deduction}. Review it and confirm that exact amount.`,
        [{ field: 'deductionAmount', message: `Confirm Rs. ${claim.proposed_deduction}.` }]);
    }
    deductionPaisa = toPaisa(claim.proposed_deduction);
    resolution = 'renter_accepted';
    claimStatus = 'agreed';
  } else if (action === 'decide_claim') {
    deductionPaisa = moneyInput(input.deductionAmount, 'deductionAmount', 'the amount kept (0 for none)');
    if (deductionPaisa < 0 || deductionPaisa > amountPaisa) throw fieldError('deductionAmount', `Decide an amount from Rs. 0 up to the deposit of Rs. ${record.amount}.`);
    resolution = 'admin_decision';
    claimStatus = 'decided';
  } else {
    resolution = 'withdrawn';
    claimStatus = 'withdrawn';
  }

  await conn.query(
    `UPDATE deposit_claims SET status = ?, deduction = ?, resolution = ?, resolution_note = ?, resolved_by = ?, resolved_at = UTC_TIMESTAMP(3)
      WHERE id = ? AND status = 'open'`,
    [claimStatus, claimStatus === 'withdrawn' ? null : fromPaisa(deductionPaisa), resolution, input.note ?? null, user.id, claim.id],
  );
  if (claimStatus !== 'withdrawn' && deductionPaisa === amountPaisa) {
    // The whole deposit is kept under an authorised decision: nothing to refund.
    await setStatus(conn, record, 'retained',
      ", retained_amount = ?, closed_at = UTC_TIMESTAMP(3), renter_acknowledgement = ?", [record.amount, resolution === 'renter_accepted' ? 'confirmed' : 'awaiting']);
    await recordPaymentEvent(conn, record, { ...event, toStatus: 'retained', retainedAmount: record.amount });
    return;
  }
  await setStatus(conn, record, 'held');
  await recordPaymentEvent(conn, record, {
    ...event, toStatus: 'held', retainedAmount: claimStatus === 'withdrawn' ? null : fromPaisa(deductionPaisa),
  });
}
