import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatWhen } from '../../utils/booking.js';
import { formatNPR } from '../../utils/format.js';
import { paymentStatusLabel } from '../../utils/payment.js';
import EquipmentImage from '../EquipmentImage.jsx';
import BookingStatusText from './BookingStatusText.jsx';

function PaymentLine({ summary }) {
  const parts = [];
  if (summary.rentalFee) parts.push(`Fee: ${paymentStatusLabel('rental_fee', summary.rentalFee.status).toLowerCase()}`);
  if (summary.deposit) parts.push(`Deposit: ${paymentStatusLabel('security_deposit', summary.deposit.status).toLowerCase()}`);
  return parts.length ? <p className="text-xs text-sage">{parts.join(' · ')}</p> : null;
}

// One booking in a list. `aside` renders extra content (e.g. owner actions) beside or below it.
export default function BookingRow({ booking, counterpart, aside }) {
  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
      <Link to={`/bookings/${booking.id}`} className="group flex min-w-0 flex-1 items-start gap-3 rounded">
        <EquipmentImage src={booking.equipment.coverImage?.url} alt="" className="w-20 shrink-0 rounded sm:w-24" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <BookingStatusText status={booking.status} viewerRole={booking.viewerRole} />
            <span className="font-mono text-xs text-sage">{booking.reference}</span>
          </div>
          <p className="mt-1 font-medium leading-snug group-hover:underline">{booking.equipment.title}</p>
          <p className="text-sm text-sage">{formatWhen(booking.startAt)} → {formatWhen(booking.endAt)}</p>
          <p className="text-sm text-sage">{formatNPR(booking.pricing.totalDue)} incl. deposit · {counterpart}</p>
          {booking.paymentSummary && <PaymentLine summary={booking.paymentSummary} />}
          {booking.status === 'pending' && booking.expiresAt && (
            <p className="text-xs text-sage">{booking.viewerRole === 'owner' ? 'Decide by' : 'Owner replies by'} {formatWhen(booking.expiresAt)}</p>
          )}
        </div>
        <ChevronRight aria-hidden="true" size={18} className="mt-1 hidden shrink-0 text-sage sm:block" />
      </Link>
      {aside && <div className="sm:shrink-0">{aside}</div>}
    </li>
  );
}
