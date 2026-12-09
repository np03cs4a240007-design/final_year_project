// Append-only payment_events writer, shared by the fee/deposit record service and the
// deposit release/refund workflow.
export async function recordPaymentEvent(conn, record, values) {
  await conn.query(
    `INSERT INTO payment_events (payment_record_id, action, from_status, to_status, amount, retained_amount,
                                 method, method_detail, external_reference, recording_mode, note, actor_id, actor_role)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [record.id, values.action, values.fromStatus ?? null, values.toStatus, values.amount ?? null, values.retainedAmount ?? null,
      values.method ?? null, values.methodDetail ?? null, values.reference ?? null, values.mode ?? null,
      values.note ?? null, values.actorId ?? null, values.actorRole],
  );
}
