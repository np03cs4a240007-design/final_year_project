// QR-verified pickup and return.
//
// FLOW
//   1. The renter, signed in, asks for a handover code. The SERVER picks the stage from the
//      booking status (approved -> pickup, active -> return) and checks the time window.
//      It returns a random 256-bit token (shown as a QR code) and an 8-character manual
//      code, both valid for HANDOVER_TOKEN_TTL_MINUTES and usable once. Only hashes are stored.
//   2. The listing owner, signed in, scans the QR code (or types the manual code). The
//      server re-checks everything: the owner's relationship to the booking, the booking
//      status, the time window, the token's expiry and use, and that no other rental of the
//      item is still out. It then records the event with the database clock.
//   3. Pickup: approved -> active. Return: active -> returned, and returned -> completed
//      as soon as the payment records are settled (services/completion.service.js).
//
// SECURITY
//   - Holding a code grants nothing: the scanner must be signed in as the listing owner.
//     The renter can show a code but cannot confirm their own handover.
//   - The QR code holds only the random token inside a URL fragment (never sent to servers
//     in request lines or logs). No ids, names, payment data or permanent secrets.
//   - The browser never says which booking, stage or time an event is for: those come from
//     the token row and the server clock. An optional expectedBookingId only narrows the
//     check ("is this the booking I opened?"); it can never widen it.
//   - Five wrong manual codes for a booking revoke its live code.
//   - Rejected attempts are logged in handover_rejections (reason code only, never the token).
//
// CONCURRENCY AND IDEMPOTENCY
//   Confirmation locks equipment -> booking -> token rows (the global lock order) and uses
//   locking reads, so simultaneous scans are serialised: the first records the event, the
//   others get 409 HANDOVER_ALREADY_RECORDED carrying the event that was recorded. A retry
//   after a lost response is therefore safe and tells the client what happened.
//   UNIQUE (booking_id, stage) and UNIQUE (token_id) on handover_events back this up.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/AppError.js';
import { formatNepalTime } from '../utils/dates.js';
import { completeIfSettled, outstandingForCompletion } from './completion.service.js';

export const MAX_MANUAL_ATTEMPTS = 5;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I confusion
const CODE_LENGTH = 8;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
const MINUTE_MS = 60_000;
const STAGE_FOR_STATUS = { approved: 'pickup', active: 'return' };
const STATUS_AFTER = { pickup: 'active', return: 'returned' };
const STATUS_BEFORE = { pickup: 'approved', return: 'active' };
const STAGE_WORD = { pickup: 'pickup', return: 'return' };

// ---------------------------------------------------------------- hashing and codes

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

// Keyed so a leaked database does not allow checking guesses of the short manual code offline.
const manualCodeHash = (bookingId, code) =>
  createHmac('sha256', env.sessionSecret).update(`handover-code:${bookingId}:${code}`).digest('hex');

function sameHash(a, b) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function newManualCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

// 'k7qm 2pxw', 'K7QM-2PXW' -> 'K7QM2PXW'
export function normaliseManualCode(code) {
  return String(code).toUpperCase().replace(/[\s-]/g, '');
}

// Accepts what a scanner read: the QR URL (https://…/scan#t=TOKEN) or the bare token.
export function extractToken(scanned) {
  const text = String(scanned).trim();
  const match = /[#&?]t=([A-Za-z0-9_-]+)/.exec(text);
  const token = match ? match[1] : text;
  return TOKEN_PATTERN.test(token) ? token : null;
}

export function qrPayloadFor(token) {
  return `${env.clientOrigin}/scan#t=${token}`;
}

// ---------------------------------------------------------------- errors

const notFound = () => new AppError(404, 'BOOKING_NOT_FOUND', 'This booking does not exist.');

const invalidCode = (method) => new AppError(400, 'HANDOVER_CODE_INVALID', method === 'manual_code'
  ? 'That code does not match this booking. Check it with the renter, or scan the QR code instead.'
  : 'This is not a valid EquipShare handover code. Ask the renter to open a fresh code on their phone.');

function alreadyRecorded(event) {
  const when = formatNepalTime(event.verified_at);
  return new AppError(409, 'HANDOVER_ALREADY_RECORDED',
    `The ${STAGE_WORD[event.stage]} of this booking was already recorded at ${when}. Nothing was changed.`,
    undefined, { event: mapEvent(event) });
}

// The status does not allow this stage. Returns the error to throw.
async function statusError(db, booking, stage) {
  const { status } = booking;
  const later = stage === 'pickup' ? ['active', 'returned', 'completed'] : ['returned', 'completed'];
  if (later.includes(status)) {
    const [[event]] = await db.query('SELECT * FROM handover_events WHERE booking_id = ? AND stage = ? FOR SHARE', [booking.id, stage]);
    if (event) return alreadyRecorded(event);
  }
  if (stage === 'return' && status === 'approved') {
    return new AppError(409, 'RETURN_BEFORE_PICKUP', 'The pickup of this booking has not been verified yet, so its return cannot be recorded.');
  }
  if (status === 'pending') return new AppError(409, 'HANDOVER_NOT_ALLOWED', 'The owner has not approved this booking yet.');
  return new AppError(409, 'HANDOVER_NOT_ALLOWED', `This booking is ${status}, so its ${STAGE_WORD[stage]} cannot be recorded.`);
}

// ---------------------------------------------------------------- windows

export function pickupWindow(booking) {
  return {
    opensAt: new Date(booking.start_at.getTime() - env.handoverPickupEarlyMinutes * MINUTE_MS),
    closesAt: booking.end_at,
  };
}

// Why this stage cannot happen right now (time window, item still out), or null.
async function stageBlocker(db, booking, stage, now, { lock = false } = {}) {
  if (stage !== 'pickup') return null; // a return may be recorded any time while the item is out
  const { opensAt, closesAt } = pickupWindow(booking);
  if (now < opensAt) {
    return new AppError(409, 'PICKUP_TOO_EARLY', `Pickup can be verified from ${formatNepalTime(opensAt)}, ${env.handoverPickupEarlyMinutes} minutes before the agreed start.`,
      undefined, { opensAt });
  }
  if (now >= closesAt) {
    return new AppError(409, 'PICKUP_WINDOW_CLOSED', `The rental period ended at ${formatNepalTime(closesAt)} without a verified pickup, so it can no longer be picked up.`);
  }
  // The same item cannot be handed to a second renter while an earlier rental is still out.
  const [others] = await db.query(
    `SELECT booking_reference, end_at FROM bookings WHERE equipment_id = ? AND status = 'active' AND id <> ? LIMIT 1 ${lock ? 'FOR SHARE' : ''}`,
    [booking.equipment_id, booking.id],
  );
  if (others.length > 0) {
    return new AppError(409, 'PREVIOUS_RENTAL_ACTIVE',
      'This item is still out with an earlier rental whose return has not been verified. Verify that return first.');
  }
  return null;
}

// ---------------------------------------------------------------- reads

const BOOKING_FOR_HANDOVER_SQL = `
  SELECT b.*, e.owner_id, e.title, rp.full_name AS renter_name
    FROM bookings b
    JOIN equipment e ON e.id = b.equipment_id
    JOIN user_profiles rp ON rp.user_id = b.renter_id
   WHERE b.id = ?`;

// With lock: equipment row, then booking row (the global lock order), then a fresh read.
async function loadBooking(conn, bookingId, { lock }) {
  if (lock) {
    const [refs] = await conn.query('SELECT equipment_id FROM bookings WHERE id = ?', [bookingId]);
    if (refs.length === 0) return null;
    await conn.query('SELECT id FROM equipment WHERE id = ? FOR UPDATE', [refs[0].equipment_id]);
    await conn.query('SELECT id FROM bookings WHERE id = ? FOR UPDATE', [bookingId]);
  }
  const [[booking]] = await conn.query(`${BOOKING_FOR_HANDOVER_SQL} ${lock ? 'FOR SHARE OF b, e' : ''}`, [bookingId]);
  return booking ?? null;
}

async function databaseNow(db) {
  const [[row]] = await db.query('SELECT UTC_TIMESTAMP(3) AS now');
  return row.now;
}

function partyRole(user, booking) {
  if (user.id === booking.renter_id) return 'renter';
  if (user.id === booking.owner_id) return 'owner';
  if (user.role === 'admin') return 'admin';
  return null;
}

function mapEvent(row) {
  return {
    stage: row.stage,
    method: row.method,
    scheduledAt: row.scheduled_at,
    verifiedAt: row.verified_at,
    // Minutes after the agreed time (negative = early). Server clock on both sides.
    minutesFromSchedule: Math.round((row.verified_at - row.scheduled_at) / MINUTE_MS),
    late: row.stage === 'return' && row.verified_at > row.scheduled_at,
    verifiedBy: 'owner',
  };
}

// The handover part of a booking's details: what has been recorded and what comes next.
export async function handoverSummary(db, booking, viewerRole) {
  const [events] = await db.query('SELECT * FROM handover_events WHERE booking_id = ? ORDER BY verified_at', [booking.id]);
  const find = (stage) => events.find((event) => event.stage === stage);
  const stage = STAGE_FOR_STATUS[booking.status] ?? null;
  const blocker = stage ? await stageBlocker(db, booking, stage, await databaseNow(db)) : null;
  const window = pickupWindow(booking);
  const [[rejections]] = await db.query('SELECT COUNT(*) AS n FROM handover_rejections WHERE booking_id = ?', [booking.id]);

  return {
    pickup: find('pickup') ? mapEvent(find('pickup')) : null,
    return: find('return') ? mapEvent(find('return')) : null,
    pickupWindow: window,
    nextStage: stage,
    ready: Boolean(stage) && !blocker,
    blocker: blocker ? { code: blocker.code, message: blocker.message, ...blocker.extra } : null,
    // The renter shows the code; the listing owner scans it. Administrators only view.
    yourPart: stage && viewerRole === 'renter' ? 'show_code' : stage && viewerRole === 'owner' ? 'scan' : null,
    outstandingForCompletion: booking.status === 'returned' ? await outstandingForCompletion(db, booking.id) : [],
    // Refused scans or codes (wrong user, expired, duplicate, wrong code). Not shown to renters.
    rejectedAttempts: viewerRole === 'renter' ? null : Number(rejections.n),
  };
}

// ---------------------------------------------------------------- issue a code (renter)

export async function issueHandoverCode(user, bookingId) {
  return withTransaction(async (conn) => {
    const booking = await loadBooking(conn, bookingId, { lock: true });
    const role = booking ? partyRole(user, booking) : null;
    if (!role) throw notFound();
    if (role === 'owner') {
      throw new AppError(403, 'HANDOVER_RENTER_SHOWS_CODE', 'The renter opens the code on their phone and you scan it. Use “Scan QR code” instead.');
    }
    if (role === 'admin') throw new AppError(403, 'HANDOVER_PARTIES_ONLY', 'Only the renter and the owner take part in a handover.');

    const stage = STAGE_FOR_STATUS[booking.status];
    if (!stage) {
      if (booking.status === 'returned' || booking.status === 'completed') {
        throw new AppError(409, 'HANDOVER_FINISHED', 'The pickup and return of this booking have both been recorded.');
      }
      throw await statusError(conn, booking, 'pickup');
    }
    const now = await databaseNow(conn);
    const blocker = await stageBlocker(conn, booking, stage, now, { lock: true });
    if (blocker) throw blocker;

    // Only one live code per booking and stage: opening a new one retires the old one.
    await conn.query(
      `UPDATE handover_tokens SET revoked_at = ?, revoke_reason = 'replaced'
        WHERE booking_id = ? AND stage = ? AND used_at IS NULL AND revoked_at IS NULL`,
      [now, booking.id, stage],
    );

    const token = randomBytes(32).toString('base64url');
    const code = newManualCode();
    const expiresAt = new Date(now.getTime() + env.handoverTokenTtlMinutes * MINUTE_MS);
    await conn.query(
      `INSERT INTO handover_tokens (booking_id, stage, issued_to, token_hash, manual_code_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [booking.id, stage, user.id, sha256(token), manualCodeHash(booking.id, code), expiresAt, now],
    );

    // The raw token and code exist only in this response; they are never stored or logged.
    return {
      bookingId: booking.id,
      reference: booking.booking_reference,
      stage,
      qrPayload: qrPayloadFor(token),
      manualCode: `${code.slice(0, 4)}-${code.slice(4)}`,
      issuedAt: now,
      expiresAt,
      validForSeconds: env.handoverTokenTtlMinutes * 60,
    };
  });
}

// ---------------------------------------------------------------- verify (owner)

// Resolves and checks a scanned token or typed code. Throws an AppError carrying
// `handoverContext` (for the rejection log) when anything is wrong; changes nothing.
async function resolve(conn, user, input, { lock }) {
  const method = input.token !== undefined ? 'qr_scan' : 'manual_code';
  const context = { method, bookingId: null, tokenId: null, wrongCode: false };
  try {
    let bookingId = input.bookingId;
    let tokenId = null;
    if (method === 'qr_scan') {
      const token = extractToken(input.token);
      const [[found]] = token ? await conn.query('SELECT id, booking_id FROM handover_tokens WHERE token_hash = ?', [sha256(token)]) : [[]];
      if (!found) throw invalidCode(method);
      ({ booking_id: bookingId, id: tokenId } = found);
    }

    const booking = await loadBooking(conn, bookingId, { lock });
    if (!booking) throw notFound();
    context.bookingId = booking.id;
    context.tokenId = tokenId;

    // Who is scanning, relative to THIS booking (from the database, not the request).
    const role = partyRole(user, booking);
    if (!role) {
      throw method === 'manual_code' ? notFound()
        : new AppError(403, 'HANDOVER_NOT_PARTICIPANT', 'This code belongs to a booking you are not part of. Only the owner of the equipment can confirm it.');
    }
    if (role === 'renter') {
      throw new AppError(403, 'HANDOVER_OWNER_MUST_SCAN', 'This is your own handover code. Show it to the owner: they scan it to confirm.');
    }
    if (role === 'admin') {
      throw new AppError(403, 'HANDOVER_OWNER_MUST_SCAN', 'Only the owner of the equipment, meeting the renter in person, can confirm a handover.');
    }
    if (input.expectedBookingId && input.expectedBookingId !== booking.id) {
      throw new AppError(409, 'HANDOVER_WRONG_BOOKING',
        `This code is for a different booking (${booking.booking_reference}, ${booking.title}), not the one you opened. Nothing was recorded.`,
        undefined, { codeBookingId: booking.id, codeBookingReference: booking.booking_reference });
    }

    const lockSql = lock ? 'FOR UPDATE' : '';
    let token;
    if (method === 'qr_scan') {
      [[token]] = await conn.query(`SELECT * FROM handover_tokens WHERE id = ? ${lockSql}`, [tokenId]);
    } else {
      const hash = manualCodeHash(booking.id, normaliseManualCode(input.code));
      const [tokens] = await conn.query(`SELECT * FROM handover_tokens WHERE booking_id = ? ORDER BY id DESC LIMIT 50 ${lockSql}`, [booking.id]);
      token = tokens.find((row) => sameHash(row.manual_code_hash, hash));
      if (!token) {
        context.wrongCode = true;
        throw invalidCode(method);
      }
      context.tokenId = token.id;
    }

    const now = await databaseNow(conn);
    if (token.used_at) {
      // Locking read: a plain read could miss an event committed while this request waited.
      const [[event]] = await conn.query('SELECT * FROM handover_events WHERE token_id = ? FOR SHARE', [token.id]);
      throw event ? alreadyRecorded(event) : new AppError(410, 'HANDOVER_CODE_USED', 'This code has already been used. Ask the renter to open a new one.');
    }
    if (token.revoked_at) {
      throw token.revoke_reason === 'too_many_attempts'
        ? new AppError(410, 'HANDOVER_CODE_LOCKED', 'This code was disabled after too many wrong attempts. Ask the renter to open a new one.')
        : new AppError(410, 'HANDOVER_CODE_REPLACED', 'The renter has opened a newer code since this one. Scan the code currently on their screen.');
    }
    if (token.expires_at <= now) {
      throw new AppError(410, 'HANDOVER_CODE_EXPIRED', `This code expired at ${formatNepalTime(token.expires_at)}. Ask the renter to open a new one; codes last ${env.handoverTokenTtlMinutes} minutes.`);
    }

    const { stage } = token;
    if (booking.status !== STATUS_BEFORE[stage]) throw await statusError(conn, booking, stage);
    const blocker = await stageBlocker(conn, booking, stage, now, { lock });
    if (blocker) throw blocker;

    return { booking, token, stage, now, method };
  } catch (error) {
    error.handoverContext = context;
    throw error;
  }
}

// After a refused attempt (its transaction rolled back): log it, and count wrong manual codes.
async function recordRejection(user, error) {
  const context = error.handoverContext;
  if (!context || !(error instanceof AppError)) return;
  try {
    await withTransaction(async (conn) => {
      if (context.wrongCode) {
        const [[live]] = await conn.query(
          `SELECT id, failed_attempts FROM handover_tokens
            WHERE booking_id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(3)
            ORDER BY id DESC LIMIT 1 FOR UPDATE`,
          [context.bookingId],
        );
        if (live) {
          const attempts = live.failed_attempts + 1;
          const lockOut = attempts >= MAX_MANUAL_ATTEMPTS;
          await conn.query(
            `UPDATE handover_tokens SET failed_attempts = ?${lockOut ? ", revoked_at = UTC_TIMESTAMP(3), revoke_reason = 'too_many_attempts'" : ''} WHERE id = ?`,
            [attempts, live.id],
          );
          error.message += lockOut
            ? ' The current code has now been disabled after too many wrong attempts; the renter must open a new one.'
            : ` ${MAX_MANUAL_ATTEMPTS - attempts} attempt${MAX_MANUAL_ATTEMPTS - attempts === 1 ? '' : 's'} left before the code is disabled.`;
        }
      }
      await conn.query(
        'INSERT INTO handover_rejections (booking_id, token_id, attempted_by, method, reason_code) VALUES (?, ?, ?, ?, ?)',
        [context.bookingId, context.tokenId, user.id, context.method, error.code],
      );
    });
  } catch (logError) {
    // Never let audit bookkeeping hide the real answer. The token is not part of this log line.
    console.error('[handover] could not record a rejected attempt:', logError.code ?? logError.message);
  }
}

function previewOf({ booking, token, stage, method }) {
  return {
    stage,
    method,
    expiresAt: token.expires_at,
    booking: {
      id: booking.id,
      reference: booking.booking_reference,
      status: booking.status,
      startAt: booking.start_at,
      endAt: booking.end_at,
      equipment: { id: booking.equipment_id, title: booking.title },
      renter: { fullName: booking.renter_name },
    },
  };
}

// Checks a code without recording anything, so the owner can see which booking and stage it
// is for before confirming. Refusals are logged exactly like refused confirmations.
export async function previewHandover(user, input) {
  try {
    return await withTransaction(async (conn) => previewOf(await resolve(conn, user, input, { lock: false })));
  } catch (error) {
    await recordRejection(user, error);
    throw error;
  }
}

// Verifies the code and records the pickup or return. Returns { bookingId, event, completed }.
export async function confirmHandover(user, input) {
  try {
    return await withTransaction(async (conn) => {
      const { booking, token, stage, now, method } = await resolve(conn, user, input, { lock: true });
      const scheduledAt = stage === 'pickup' ? booking.start_at : booking.end_at;

      try {
        await conn.query(
          `INSERT INTO handover_events (booking_id, equipment_id, stage, token_id, presented_by, verified_by, method, scheduled_at, verified_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [booking.id, booking.equipment_id, stage, token.id, token.issued_to, user.id, method, scheduledAt, now],
        );
      } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
        // Unreachable while the locks above hold; the unique keys are the last line of defence.
        const [[event]] = await conn.query('SELECT * FROM handover_events WHERE booking_id = ? AND stage = ?', [booking.id, stage]);
        throw alreadyRecorded(event);
      }

      const [used] = await conn.query('UPDATE handover_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL', [now, token.id]);
      if (used.affectedRows !== 1) throw new AppError(409, 'HANDOVER_CHANGED', 'This code was just used or replaced. Refresh and try again.');
      await conn.query(
        `UPDATE handover_tokens SET revoked_at = ?, revoke_reason = 'stage_completed'
          WHERE booking_id = ? AND stage = ? AND used_at IS NULL AND revoked_at IS NULL`,
        [now, booking.id, stage],
      );

      const [moved] = await conn.query('UPDATE bookings SET status = ? WHERE id = ? AND status = ?', [STATUS_AFTER[stage], booking.id, STATUS_BEFORE[stage]]);
      if (moved.affectedRows !== 1) throw new AppError(409, 'BOOKING_CHANGED', 'This booking was just changed by someone else. Refresh and try again.');
      const how = method === 'qr_scan' ? 'QR code scanned' : 'manual code entered';
      await conn.query(
        'INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [booking.id, STATUS_BEFORE[stage], STATUS_AFTER[stage], user.id, `${stage === 'pickup' ? 'Pickup' : 'Return'} verified in person (${how}).`, now],
      );

      const completed = stage === 'return' ? await completeIfSettled(conn, booking.id) : false;
      const [[event]] = await conn.query('SELECT * FROM handover_events WHERE booking_id = ? AND stage = ?', [booking.id, stage]);
      return { bookingId: booking.id, event: mapEvent(event), completed };
    });
  } catch (error) {
    await recordRejection(user, error);
    throw error;
  }
}
