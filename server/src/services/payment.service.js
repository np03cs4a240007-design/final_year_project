// Payment and security-deposit RECORDS.
//
// EquipShare does not process payments or move money. These records describe what the
// people involved say happened outside the platform (cash at pickup, a bank transfer…),
// labelled either as a manual record or as a simulation for demonstrations.
//
// WHO MAY DO WHAT (enforced here; see docs/api.md "Payments")
//   Listing owner  records money they received or handed back: fee paid / failed / refunded,
//                  deposit held. They cannot change amounts. Releasing, refunding or keeping
//                  a deposit follows the deposit workflow (services/deposit.service.js).
//   Administrator  never records that money moved (no paid / failed / refunded / held /
//                  refund result). They may cancel unpaid records, start a deposit refund, and
//                  open, decide or withdraw deposit claims. A note is required and every
//                  administrator action is audit-logged. History is append-only for everyone.
//   Renter         records nothing (so cannot mark their own fee paid or deposit returned).
//                  They confirm or dispute outcomes that concern money owed back to them,
//                  and may accept an owner's proposed deposit deduction.
//   System         creates records when a booking is approved; cancels unpaid records when
//                  a confirmed booking is cancelled.
//
// AMOUNTS always equal the booking's stored snapshot; an action reporting a different
// amount is rejected (AMOUNT_MISMATCH). Partial payments are not supported.
import { env } from '../config/env.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';
import { fromPaisa, toPaisa } from '../utils/money.js';
import { completeIfSettled } from './completion.service.js';
import {
  DEPOSIT_ACTIONS, allowedDepositActions, depositContext, mapDepositDetails, performDepositAction,
} from './deposit.service.js';
import { recordPaymentEvent as recordEvent } from './paymentEvents.js';

const LIVE_BOOKING_STATUSES = new Set(['approved', 'active', 'returned', 'completed']);
// Only the person who handled the money can say it moved. Administrators never record that a
// payment was received, a deposit held or anything refunded: that would be a confirmation
// nobody gave. They cancel unpaid records and decide claims instead (audit-logged).
const MONEY_HANDLER = ['owner'];
const TERMINAL_STATUSES = new Set(['refunded', 'returned', 'retained', 'partially_retained', 'cancelled']);
const LABELS = { rental_fee: 'rental fee', security_deposit: 'security deposit' };

// The action table. `from` lists the statuses the action may start from.
const ACTIONS = {
  mark_paid: { component: 'rental_fee', from: ['pending', 'failed'], to: 'paid', roles: MONEY_HANDLER, money: 'full', needsLiveBooking: true, verb: 'marked as paid' },
  mark_failed: { component: 'rental_fee', from: ['pending'], to: 'failed', roles: MONEY_HANDLER, noteRequired: true, needsLiveBooking: true, verb: 'marked as failed' },
  mark_refunded: { component: 'rental_fee', from: ['paid'], to: 'refunded', roles: MONEY_HANDLER, money: 'full', noteRequired: true, acknowledge: true, verb: 'marked as refunded' },
  mark_held: { component: 'security_deposit', from: ['pending'], to: 'held', roles: MONEY_HANDLER, money: 'full', needsLiveBooking: true, verb: 'marked as received' },
  cancel: { component: null, from: { rental_fee: ['pending', 'failed'], security_deposit: ['pending'] }, to: 'cancelled', roles: ['admin'], noteRequired: true, verb: 'cancelled' },
  confirm_receipt: { acknowledgement: 'confirmed', roles: ['renter'] },
  dispute: { acknowledgement: 'disputed', roles: ['renter'], noteRequired: true },
  // An administrator's decision on a dispute. It never changes the amount or status.
  resolve_dispute: { resolvesDispute: true, roles: ['admin'], noteRequired: true },
};

// ---------------------------------------------------------------- helpers

const notFound = () => new AppError(404, 'BOOKING_NOT_FOUND', 'This booking does not exist.');
const rupees = (amount) => `Rs. ${amount}`;

function fieldError(field, message, code = 'VALIDATION_ERROR', status = 400) {
  return new AppError(status, code, code === 'VALIDATION_ERROR' ? 'Some fields need attention.' : message, [{ field, message }]);
}

function partyRole(user, booking) {
  if (user.id === booking.renter_id) return 'renter';
  if (user.id === booking.owner_id) return 'owner';
  if (user.role === 'admin') return 'admin';
  return null;
}

function fromStatuses(definition, component) {
  return Array.isArray(definition.from) ? definition.from : definition.from[component];
}

// The payment actions this viewer may take on a record right now. `depositCtx` (claims,
// refunds, inspection) is needed for the deposit workflow actions.
export function allowedPaymentActions(record, booking, role, depositCtx = null) {
  const generic = Object.entries(ACTIONS)
    .filter(([, def]) => {
      if (!def.roles.includes(role)) return false;
      if (def.acknowledgement) return record.renter_acknowledgement === 'awaiting';
      if (def.resolvesDispute) return record.renter_acknowledgement === 'disputed';
      if (def.component && def.component !== record.component) return false;
      if (!fromStatuses(def, record.component).includes(record.status)) return false;
      if (def.needsLiveBooking && !LIVE_BOOKING_STATUSES.has(booking.status)) return false;
      return true;
    })
    .map(([name]) => name);
  return depositCtx ? [...generic, ...allowedDepositActions(record, booking, role, depositCtx)] : generic;
}

const BOOKING_FOR_PAYMENTS_SQL = `
  SELECT b.id, b.booking_reference, b.status, b.renter_id, b.start_at, b.end_at,
         b.rental_amount, b.deposit_amount, e.owner_id
    FROM bookings b JOIN equipment e ON e.id = b.equipment_id
   WHERE b.id = ?
     FOR UPDATE OF b`;

// ---------------------------------------------------------------- booking integration

// Creates the expected records for a newly approved booking (inside its transaction).
// No deposit record is created when the listing takes no deposit.
export async function createPaymentRecords(conn, booking) {
  const components = [['rental_fee', booking.rental_amount]];
  if (toPaisa(booking.deposit_amount) > 0) components.push(['security_deposit', booking.deposit_amount]);
  for (const [component, amount] of components) {
    const [result] = await conn.query(
      'INSERT IGNORE INTO payment_records (booking_id, component, amount) VALUES (?, ?, ?)',
      [booking.id, component, amount],
    );
    if (result.affectedRows === 1) {
      await recordEvent(conn, { id: result.insertId }, {
        action: 'created', toStatus: 'pending', amount, actorRole: 'system',
        note: 'Expected amount taken from the approved booking.',
      });
    }
  }
}

// When a confirmed booking is cancelled, unpaid records are cancelled with it. Money already
// recorded (fee paid, deposit held) stays as it is so the owner can record the refund/return.
export async function cancelOpenRecords(conn, bookingId) {
  const [records] = await conn.query(
    `SELECT * FROM payment_records
      WHERE booking_id = ? AND ((component = 'rental_fee' AND status IN ('pending', 'failed'))
                             OR (component = 'security_deposit' AND status = 'pending'))
      FOR UPDATE`,
    [bookingId],
  );
  for (const record of records) {
    await conn.query("UPDATE payment_records SET status = 'cancelled', closed_at = UTC_TIMESTAMP(3) WHERE id = ?", [record.id]);
    await recordEvent(conn, record, {
      action: 'booking_cancelled', fromStatus: record.status, toStatus: 'cancelled', actorRole: 'system',
      note: 'The booking was cancelled before this was paid.',
    });
  }
}

// Short status summary for the booking details response.
export async function paymentSummary(db, bookingId) {
  const [rows] = await db.query('SELECT component, status, renter_acknowledgement FROM payment_records WHERE booking_id = ?', [bookingId]);
  const pick = (component) => {
    const row = rows.find((r) => r.component === component);
    return row ? { status: row.status, renterAcknowledgement: row.renter_acknowledgement } : null;
  };
  return { rentalFee: pick('rental_fee'), deposit: pick('security_deposit') };
}

// ---------------------------------------------------------------- reads

function returnedAmount(record) {
  if (record.status === 'returned') return record.amount;
  if (record.status === 'retained') return '0.00';
  if (record.status === 'partially_retained') return fromPaisa(toPaisa(record.amount) - toPaisa(record.retained_amount));
  return null;
}

function mapRecord(record, booking, role, depositCtx = null) {
  return {
    id: record.id,
    component: record.component,
    amount: record.amount,
    status: record.status,
    method: record.method,
    methodDetail: record.method_detail,
    reference: record.external_reference,
    recordingMode: record.recording_mode,
    retainedAmount: record.retained_amount,
    returnedAmount: record.component === 'security_deposit' ? returnedAmount(record) : null,
    renterAcknowledgement: record.renter_acknowledgement,
    settledAt: record.settled_at,
    closedAt: record.closed_at,
    updatedAt: record.updated_at,
    allowedActions: allowedPaymentActions(record, booking, role, depositCtx),
    // Deposit only: inspection, claims, refund attempts and why it cannot be released yet.
    ...(depositCtx ? mapDepositDetails(depositCtx, record, booking) : {}),
  };
}

async function loadLedger(conn, booking, role) {
  const [records] = await conn.query('SELECT * FROM payment_records WHERE booking_id = ?', [booking.id]);
  const [events] = await conn.query(
    `SELECT ev.*, r.component FROM payment_events ev JOIN payment_records r ON r.id = ev.payment_record_id
      WHERE r.booking_id = ? ORDER BY ev.created_at, ev.id`,
    [booking.id],
  );
  const find = (component) => records.find((record) => record.component === component);
  const fee = find('rental_fee');
  const deposit = find('security_deposit');

  return {
    bookingId: booking.id,
    reference: booking.booking_reference,
    bookingStatus: booking.status,
    viewerRole: role,
    simulationEnabled: env.paymentSimulationEnabled,
    notice: 'EquipShare records payments made outside the platform. It does not process or transfer money.',
    totals: {
      rentalFee: booking.rental_amount,
      deposit: booking.deposit_amount,
      totalDue: fromPaisa(toPaisa(booking.rental_amount) + toPaisa(booking.deposit_amount)),
    },
    rentalFee: fee ? mapRecord(fee, booking, role) : null,
    deposit: deposit ? mapRecord(deposit, booking, role, await depositContext(conn, booking, deposit)) : null,
    history: events.map((event) => ({
      component: event.component,
      action: event.action,
      fromStatus: event.from_status,
      toStatus: event.to_status,
      amount: event.amount,
      retainedAmount: event.retained_amount,
      method: event.method,
      methodDetail: event.method_detail,
      reference: event.external_reference,
      recordingMode: event.recording_mode,
      note: event.note,
      by: event.actor_role,
      at: event.created_at,
    })),
  };
}

// The payment ledger of one booking, for its renter, the listing owner or an administrator.
export async function getPaymentLedger(bookingId, viewer) {
  return withTransaction(async (conn) => {
    const [[booking]] = await conn.query(BOOKING_FOR_PAYMENTS_SQL, [bookingId]);
    const role = booking ? partyRole(viewer, booking) : null;
    if (!role) throw notFound();
    // Bookings confirmed before this module existed get their records on first view.
    if (LIVE_BOOKING_STATUSES.has(booking.status)) await createPaymentRecords(conn, booking);
    return loadLedger(conn, booking, role);
  });
}

// ---------------------------------------------------------------- actions

export async function performPaymentAction(user, recordId, input) {
  const isDepositStep = Object.hasOwn(DEPOSIT_ACTIONS, input.action);
  const definition = isDepositStep ? DEPOSIT_ACTIONS[input.action] : ACTIONS[input.action];

  return withTransaction(async (conn) => {
    // Lock order: booking, then payment record (bookings lock equipment -> booking -> records).
    const [refs] = await conn.query('SELECT booking_id FROM payment_records WHERE id = ?', [recordId]);
    if (refs.length === 0) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'This payment record does not exist.');
    const [[booking]] = await conn.query(BOOKING_FOR_PAYMENTS_SQL, [refs[0].booking_id]);
    const [[record]] = await conn.query('SELECT * FROM payment_records WHERE id = ? FOR UPDATE', [recordId]);

    const role = partyRole(user, booking);
    if (!role) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'This payment record does not exist.');

    if (!definition.roles.includes(role)) {
      const message = {
        renter: 'Only the owner who received or returned the money, or an administrator, can record this.',
        owner: input.action === 'accept_deduction' ? 'Only the renter can accept a proposed deduction.' : 'Only administrators can do this.',
        admin: input.action === 'propose_deduction' ? 'Administrators decide claims directly; only the owner proposes an amount.'
          : ['mark_paid', 'mark_failed', 'mark_refunded', 'mark_held', 'complete_refund'].includes(input.action)
            ? 'Administrators cannot record that money was paid, received or refunded. Only the owner who handled it can confirm that; administrators can cancel unpaid records or decide claims.'
            : 'Only the renter can do this.',
      }[role];
      throw new AppError(403, 'PAYMENT_ACTION_FORBIDDEN', message);
    }
    if (definition.noteRequired && !input.note) {
      throw fieldError('note', input.action === 'dispute' ? 'Explain what is wrong so an administrator can look into it.' : 'Add a short note explaining this change.');
    }
    if (role === 'admin' && !input.note) {
      throw fieldError('note', 'Administrators must give a note. It is recorded in the audit log.');
    }

    // Renter confirmation or dispute of an outcome: the status itself does not change.
    if (definition.acknowledgement) {
      if (record.renter_acknowledgement !== 'awaiting') {
        throw new AppError(409, 'NOTHING_TO_ACKNOWLEDGE', 'There is nothing for you to confirm or dispute on this record.');
      }
      await conn.query('UPDATE payment_records SET renter_acknowledgement = ? WHERE id = ?', [definition.acknowledgement, record.id]);
      await recordEvent(conn, record, {
        action: input.action, fromStatus: record.status, toStatus: record.status, note: input.note, actorId: user.id, actorRole: role,
      });
      return loadLedger(conn, booking, role);
    }

    // The record must still match the booking's stored snapshot (integrity check).
    const expected = record.component === 'rental_fee' ? booking.rental_amount : booking.deposit_amount;
    if (record.amount !== expected) {
      throw new AppError(409, 'SNAPSHOT_MISMATCH', 'This payment record no longer matches the booking. Contact an administrator.');
    }

    if (definition.resolvesDispute) {
      await resolveDispute(conn, user, record, input);
    } else if (isDepositStep) {
      await performDepositAction(conn, user, role, booking, record, input);
    } else {
      await recordFeeOrHold(conn, user, role, booking, record, input, definition);
    }

    if (role === 'admin') {
      const [[after]] = await conn.query('SELECT status FROM payment_records WHERE id = ?', [record.id]);
      await conn.query(
        `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, reason, details)
         VALUES (?, ?, 'payment_record', ?, ?, ?)`,
        [user.id, `payment.${input.action}`, record.id, input.note, JSON.stringify(definition.resolvesDispute
          // A dispute decision changes the acknowledgement only; the status is recorded to show it stayed.
          ? { from: record.renter_acknowledgement, to: 'dispute_resolved', decision: input.disputeOutcome, status: after.status, bookingId: booking.id }
          : { from: record.status, to: after.status, bookingId: booking.id })],
      );
    }

    // Settling the last open record of a returned booking completes it.
    if (booking.status === 'returned') await completeIfSettled(conn, booking.id);

    const [[fresh]] = await conn.query(BOOKING_FOR_PAYMENTS_SQL, [booking.id]);
    return loadLedger(conn, fresh, role);
  });
}

// Fee actions, deposit received, and administrator cancellation of unpaid records.
async function recordFeeOrHold(conn, user, role, booking, record, input, definition) {
  if (definition.component && definition.component !== record.component) {
    throw fieldError('action', `This action does not apply to the ${LABELS[record.component]}.`);
  }
  if (!fromStatuses(definition, record.component).includes(record.status)) {
    throw new AppError(409, 'INVALID_PAYMENT_TRANSITION',
      `The ${LABELS[record.component]} is ${record.status.replace('_', ' ')}, so it cannot be ${definition.verb}.`);
  }
  if (definition.needsLiveBooking && !LIVE_BOOKING_STATUSES.has(booking.status)) {
    throw new AppError(409, 'BOOKING_NOT_CONFIRMED', `This booking is ${booking.status}, so payments cannot be recorded against it.`);
  }

  const movesMoney = definition.money === 'full';
  if (movesMoney) {
    if (!input.amount) throw fieldError('amount', `Enter the amount: ${rupees(record.amount)}.`);
    if (input.amount !== record.amount) {
      throw fieldError('amount', `The amount must be exactly ${rupees(record.amount)}, the agreed ${LABELS[record.component]}. Partial payments are not supported.`, 'AMOUNT_MISMATCH');
    }
    if (!input.mode) throw fieldError('mode', 'Say whether this is a manual record or a simulation.');
    if (input.mode === 'simulated' && !env.paymentSimulationEnabled) throw fieldError('mode', 'Simulated payment records are turned off on this server.');
    if (!input.method) throw fieldError('method', 'Choose how the money was handed over.');
  }

  const toStatus = definition.to;
  const sets = ['status = ?'];
  const params = [toStatus];
  if (movesMoney) {
    sets.push('method = ?', 'method_detail = ?', 'external_reference = ?', 'recording_mode = ?');
    params.push(input.method, input.methodDetail ?? null, input.reference ?? null, input.mode);
  }
  if (toStatus === 'paid' || toStatus === 'held') sets.push('settled_at = UTC_TIMESTAMP(3)');
  if (TERMINAL_STATUSES.has(toStatus)) sets.push('closed_at = UTC_TIMESTAMP(3)');
  if (definition.acknowledge) sets.push("renter_acknowledgement = 'awaiting'");

  const [result] = await conn.query(`UPDATE payment_records SET ${sets.join(', ')} WHERE id = ? AND status = ?`, [...params, record.id, record.status]);
  if (result.affectedRows !== 1) throw new AppError(409, 'PAYMENT_CHANGED', 'This record was just changed by someone else. Refresh and try again.');

  await recordEvent(conn, record, {
    action: input.action,
    fromStatus: record.status,
    toStatus,
    amount: movesMoney ? input.amount : null,
    method: movesMoney ? input.method : null,
    methodDetail: movesMoney ? input.methodDetail : null,
    reference: movesMoney ? input.reference : null,
    mode: movesMoney ? input.mode : null,
    note: input.note,
    actorId: user.id,
    actorRole: role,
  });
}

const DISPUTE_OUTCOMES = {
  record_stands: 'the record stands as written',
  renter_upheld: 'the renter’s dispute is upheld',
};

// Records an administrator's decision on a disputed outcome. Only the acknowledgement flag
// changes (to dispute_resolved); the amount, status and earlier events are never altered.
async function resolveDispute(conn, user, record, input) {
  if (record.renter_acknowledgement !== 'disputed') {
    throw new AppError(409, 'NO_DISPUTE', 'This record has no open dispute to decide.');
  }
  if (!input.disputeOutcome) throw fieldError('disputeOutcome', 'Choose whether the record stands or the dispute is upheld.');
  const [result] = await conn.query(
    "UPDATE payment_records SET renter_acknowledgement = 'dispute_resolved' WHERE id = ? AND renter_acknowledgement = 'disputed'", [record.id],
  );
  if (result.affectedRows !== 1) throw new AppError(409, 'PAYMENT_CHANGED', 'This record was just changed by someone else. Refresh and try again.');
  await recordEvent(conn, record, {
    action: 'resolve_dispute', fromStatus: record.status, toStatus: record.status, actorId: user.id, actorRole: 'admin',
    note: `Decision: ${DISPUTE_OUTCOMES[input.disputeOutcome]}. ${input.note}`,
  });
}

