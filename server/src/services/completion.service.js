// When a rental is finished.
//
// A booking moves returned -> completed only when ALL of these hold:
//   1. the return was verified by QR handover (status 'returned'),
//   2. the rental fee record is settled: paid, refunded, or cancelled by an administrator,
//   3. the deposit record, if the booking has one, is settled: returned, retained,
//      partially retained, or cancelled by an administrator.
// It is checked after the return handover and after every payment change, inside the same
// transaction, so it happens as soon as the last condition becomes true.
// A renter's dispute of a deposit outcome is a flag on the payment record; it does not
// block completion (there is no dispute resolution workflow yet).

const FEE_SETTLED = new Set(['paid', 'refunded', 'cancelled']);
const DEPOSIT_SETTLED = new Set(['returned', 'retained', 'partially_retained', 'cancelled']);
const COMPLETION_NOTE = 'Return verified and payment records settled.';

// What still stands between this booking and completion (empty when nothing does).
export async function outstandingForCompletion(db, bookingId, { lock = false } = {}) {
  const [records] = await db.query(`SELECT component, status FROM payment_records WHERE booking_id = ? ${lock ? 'FOR SHARE' : ''}`, [bookingId]);
  const fee = records.find((record) => record.component === 'rental_fee');
  const deposit = records.find((record) => record.component === 'security_deposit');
  const outstanding = [];
  if (!fee || !FEE_SETTLED.has(fee.status)) outstanding.push('rental_fee');
  if (deposit && !DEPOSIT_SETTLED.has(deposit.status)) outstanding.push('security_deposit');
  return outstanding;
}

// Call with the booking row already locked by the caller's transaction.
// Returns true when the booking was completed now.
export async function completeIfSettled(conn, bookingId) {
  const [[booking]] = await conn.query('SELECT status FROM bookings WHERE id = ? FOR UPDATE', [bookingId]);
  if (booking?.status !== 'returned') return false;
  if ((await outstandingForCompletion(conn, bookingId, { lock: true })).length > 0) return false;

  const [result] = await conn.query("UPDATE bookings SET status = 'completed' WHERE id = ? AND status = 'returned'", [bookingId]);
  if (result.affectedRows !== 1) return false;
  await conn.query(
    "INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by, note) VALUES (?, 'returned', 'completed', NULL, ?)",
    [bookingId, COMPLETION_NOTE],
  );
  return true;
}
