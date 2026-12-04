// Frontend unit tests (Vitest): money and Nepal-time formatting, booking time helpers,
// QR token parsing, handover and condition wording, report/audit labels, validation, and
// the photo checks run before upload.
import { describe, expect, test } from 'vitest';
import { checkPhotos } from '../components/owner/PhotoPicker.jsx';
import { auditActionLabel, auditTargetLink } from './admin.js';
import { addDaysToDate, formatDuration, formatWhen, nepalInstant, nepalParts } from './booking.js';
import { timingNote } from './condition.js';
import { formatDate, formatDateTime, formatNPR } from './format.js';
import { describeHandoverError, lateness, tokenFromScan } from './handover.js';
import { paymentStatusLabel } from './payment.js';
import { validateEmail, validateNewPassword } from './validation.js';

describe('money and dates', () => {
  test('NPR uses Indian digit grouping and never invents a value', () => {
    expect(formatNPR('150000.00')).toBe('Rs. 1,50,000');
    expect(formatNPR('1500.50')).toBe('Rs. 1,500.5');
    expect(formatNPR(null)).toBe('—');
    expect(formatNPR('abc')).toBe('—');
  });

  test('instants are shown in Nepal time (UTC+05:45)', () => {
    expect(formatDateTime('2026-10-26T08:15:00.000Z')).toBe('26 Oct 2026, 14:00:00 NPT');
    expect(formatWhen('2026-11-15T03:15:00Z')).toBe('Sun, 15 Nov 2026, 09:00');
    expect(formatDateTime('not a date')).toBe('—');
    expect(formatDate('2026-11-03')).toBe('3 Nov 2026');
  });

  test('booking time helpers round-trip Nepal local times', () => {
    const iso = nepalInstant('2026-11-15', '09:00');
    expect(iso).toBe('2026-11-15T09:00:00+05:45');
    expect(nepalParts(new Date(iso).toISOString())).toEqual({ date: '2026-11-15', time: '09:00' });
    expect(addDaysToDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(formatDuration(3000)).toBe('2 days 2 hours');
    expect(formatDuration(0)).toBe('0 min');
  });
});

describe('QR handover', () => {
  test('the scanned QR link or a bare token yields the token', () => {
    const token = 'a'.repeat(43);
    expect(tokenFromScan(`http://localhost:5173/scan#t=${token}`)).toBe(token);
    expect(tokenFromScan(`  ${token} `)).toBe(token);
  });

  test('error descriptions keep the server message and treat duplicates as information', () => {
    const duplicate = describeHandoverError({ code: 'HANDOVER_ALREADY_RECORDED', message: 'Already recorded at 10:00.', data: { error: { event: { stage: 'pickup' } } } });
    expect(duplicate).toMatchObject({ title: 'Already recorded', tone: 'info', message: 'Already recorded at 10:00.' });
    expect(describeHandoverError({ code: 'SOMETHING_NEW', message: 'x' }).title).toBe('Not recorded');
  });

  test('lateness is only reported for late returns', () => {
    expect(lateness({ late: true, minutesFromSchedule: 75 })).toBe('1 h 15 min after the agreed return time');
    expect(lateness({ late: false, minutesFromSchedule: -5 })).toBeNull();
  });
});

describe('condition reports', () => {
  test('timing uses the exact order, also within the same minute', () => {
    expect(timingNote({ minutesFromHandover: 0, recordedBeforeHandover: true }, 'pickup')).toBe('less than a minute before the pickup was verified');
    expect(timingNote({ minutesFromHandover: 0, recordedBeforeHandover: false }, 'return')).toBe('less than a minute after the return was verified');
    expect(timingNote({ minutesFromHandover: null }, 'return')).toBe('Recorded while the item was still out');
  });

  test('photos are checked for type, size and count before upload', () => {
    const file = (name, type, size = 1000) => ({ name, type, size });
    const { accepted, problems } = checkPhotos(
      [file('a.jpg', 'image/jpeg'), file('b.gif', 'image/gif'), file('c.png', 'image/png', 6 * 1024 * 1024), file('d.webp', 'image/webp')],
      0, { maxPhotos: 2, owner: 'a report' },
    );
    expect(accepted.map((f) => f.name)).toEqual(['a.jpg', 'd.webp']);
    expect(problems).toHaveLength(2);
    expect(checkPhotos([file('e.jpg', 'image/jpeg')], 2, { maxPhotos: 2, owner: 'a report' }).problems[0]).toMatch(/a report can have at most 2/);
  });
});

describe('labels and validation', () => {
  test('payment and audit labels', () => {
    expect(paymentStatusLabel('security_deposit', 'held')).toBe('Held by the owner');
    expect(paymentStatusLabel('rental_fee', 'pending')).toBe('Not paid yet');
    expect(auditActionLabel('user.suspend')).toBe('Suspended account');
    expect(auditActionLabel('payment.mark_paid')).toBe('Payment: mark paid');
    expect(auditTargetLink({ targetType: 'user_report', targetId: 7 })).toBe('/admin/reports/7');
    expect(auditTargetLink({ targetType: 'payment_record', targetId: 3, details: { bookingId: 9 } })).toBe('/bookings/9');
  });

  test('client-side form checks mirror the server rules', () => {
    expect(validateEmail('not-an-email')).toBeTruthy();
    expect(validateEmail('name@example.com')).toBeFalsy();
    expect(validateNewPassword('short1')).toBeTruthy();
    expect(validateNewPassword('long-enough-1')).toBeFalsy();
  });
});
