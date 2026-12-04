// One listing in search results. On phones a compact horizontal card (photo left), from
// small tablets a vertical card in a grid. Everything shown comes from the listing record:
// availability is only stated when the visitor chose dates and the server checked them, and
// the location is the city/area plus an approximate distance.
import { CalendarCheck, CalendarX, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatNPR } from '../../utils/format.js';
import { formatDistance } from '../../utils/geo.js';
import { CONDITION_LABELS, formatLocation, formatRate } from '../../utils/listing.js';
import EquipmentImage from '../EquipmentImage.jsx';
import { RatingSummary } from '../review/Stars.jsx';

// openText: shown when no dates were checked (e.g. featured listings): the listing is active
// and accepts requests, which says nothing about specific dates.
export function AvailabilityBadge({ availability, openText }) {
  if (availability.status === 'available') {
    return <span className="inline-flex items-center gap-1 text-xs font-medium text-forest"><CalendarCheck aria-hidden="true" size={14} />Available for your dates</span>;
  }
  if (availability.status === 'unavailable') {
    return <span className="inline-flex items-center gap-1 text-xs text-sage" title={availability.reason}><CalendarX aria-hidden="true" size={14} />Not available: {availability.reason}</span>;
  }
  return openText ? <span className="inline-flex items-center gap-1 text-xs text-sage"><CalendarCheck aria-hidden="true" size={14} />{openText}</span> : null;
}

export default function EquipmentCard({ item, detailSearch = '', backTo, openText, className = '' }) {
  const unavailable = item.availability.status === 'unavailable';
  const distance = formatDistance(item.distanceKm);
  return (
    <li className={`h-full ${className}`}>
      <Link to={`/equipment/${item.id}${detailSearch}`} state={{ backTo }}
        className="group flex h-full gap-3 overflow-hidden rounded-card border border-line bg-surface p-2 shadow-soft transition-colors hover:border-sage sm:flex-col sm:gap-0 sm:p-0">
        <EquipmentImage src={item.coverImage?.url} alt="" muted={unavailable}
          className="w-28 shrink-0 rounded-control sm:w-full sm:rounded-none" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:p-3">
          <div className="flex items-start justify-between gap-2">
            <h3 className={`line-clamp-2 font-medium leading-snug group-hover:underline ${unavailable ? 'text-sage' : ''}`}>{item.title}</h3>
            {item.isDemoData && <span className="shrink-0 rounded border border-line px-1 text-[10px] uppercase tracking-wide text-sage">Demo</span>}
          </div>
          <p className="text-xs text-sage">{item.category.name} · {CONDITION_LABELS[item.condition]} condition</p>
          <p className="mt-0.5 text-sm"><span className="font-semibold">{formatRate(item.rentalRate, item.pricingUnit)}</span></p>
          <p className="text-xs text-sage">{Number(item.depositAmount) > 0 ? `${formatNPR(item.depositAmount)} deposit` : 'No deposit'}</p>
          <p className="flex items-center gap-1 text-xs text-sage">
            <MapPin aria-hidden="true" size={13} className="shrink-0" />
            <span className="truncate">{formatLocation(item.location)}{distance ? ` · ${distance}` : ''}</span>
          </p>
          <RatingSummary rating={item.rating} size={12} className="text-xs" />
          <div className="mt-auto pt-1"><AvailabilityBadge availability={item.availability} openText={openText} /></div>
        </div>
      </Link>
    </li>
  );
}
