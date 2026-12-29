// The booking at a glance: what, when, how much, and where it stands (booking status, the
// owner's decision and the payment records). Every value comes from the booking response.
import { CalendarDays, CheckCircle2, CreditCard, Wallet } from 'lucide-react';
import { OWNER_APPROVAL_LABELS, formatWhen } from '../../utils/booking.js';
import { formatNPR } from '../../utils/format.js';
import { paymentStatusLabel } from '../../utils/payment.js';
import EquipmentImage from '../EquipmentImage.jsx';
import BookingStatusText from './BookingStatusText.jsx';

function Item({ icon: Icon, label, children }) {
  return (
    <div className="flex gap-3 py-2.5">
      <Icon aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-sage" />
      <div className="min-w-0">
        <dt className="text-xs text-sage">{label}</dt>
        <dd className="text-sm">{children}</dd>
      </div>
    </div>
  );
}

export default function BookingSummary({ booking }) {
  const payments = booking.paymentSummary ?? {};
  const paymentText = [
    payments.rentalFee && `Fee: ${paymentStatusLabel('rental_fee', payments.rentalFee.status)}`,
    payments.deposit && `Deposit: ${paymentStatusLabel('security_deposit', payments.deposit.status)}`,
  ].filter(Boolean);
  return (
    <section aria-label="Booking summary" className="rounded border border-line bg-surface p-4">
      <div className="flex gap-3">
        <EquipmentImage src={booking.equipment.coverImage?.url} alt="" className="w-20 shrink-0 rounded" />
        <div className="min-w-0">
          <BookingStatusText status={booking.status} viewerRole={booking.viewerRole} />
          <p className="mt-1 font-medium leading-snug">{booking.equipment.title}</p>
          <p className="font-mono text-xs text-sage">{booking.reference}</p>
        </div>
      </div>
      <dl className="mt-3 grid divide-y divide-line border-t border-line sm:grid-cols-2 sm:divide-y-0 sm:gap-x-6">
        <Item icon={CalendarDays} label="Rental dates (Nepal time)">{formatWhen(booking.startAt)} → {formatWhen(booking.endAt)}</Item>
        <Item icon={CheckCircle2} label="Owner approval">{OWNER_APPROVAL_LABELS[booking.status]}</Item>
        <Item icon={Wallet} label="Rental fee + security deposit">
          {formatNPR(booking.pricing.rentalAmount)} + {formatNPR(booking.pricing.depositAmount)} = <strong>{formatNPR(booking.pricing.totalDue)}</strong>
        </Item>
        <Item icon={CreditCard} label="Payment status">
          {paymentText.length ? paymentText.join(' · ') : 'Payment records are created when the owner approves.'}
        </Item>
      </dl>
    </section>
  );
}
