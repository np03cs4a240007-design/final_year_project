// A short preview of one listing, used in map popups and in the list next to the map.
// Availability is only stated for dates the server checked; distances are approximate.
import { Link } from 'react-router-dom';
import { formatDistance } from '../../utils/geo.js';
import { formatRate } from '../../utils/listing.js';
import EquipmentImage from '../EquipmentImage.jsx';

export function availabilityText(item) {
  if (item.availability.status === 'available') return { tone: 'text-forest', text: 'Available for your dates' };
  if (item.availability.status === 'unavailable') return { tone: 'text-sage', text: `Not available: ${item.availability.reason}` };
  return { tone: 'text-sage', text: 'Choose dates to check availability' };
}

export default function ListingPreview({ item, detailSearch = '', backTo }) {
  const availability = availabilityText(item);
  const distance = formatDistance(item.distanceKm);
  return (
    <div className="flex w-56 gap-3">
      <div className="w-20 shrink-0"><EquipmentImage src={item.coverImage?.url} alt="" muted={item.availability.status === 'unavailable'} /></div>
      <div className="min-w-0">
        <p className="font-medium leading-snug text-ink">{item.title}</p>
        {item.isDemoData && <p className="text-[11px] uppercase tracking-wide text-sage">Demo data</p>}
        <p className="text-ink">{formatRate(item.rentalRate, item.pricingUnit)}</p>
        <p className="text-xs text-sage">{distance ? `${distance} away · ` : ''}{item.location.area ? `${item.location.area}, ` : ''}{item.location.city}</p>
        <p className={`text-xs ${availability.tone}`}>{availability.text}</p>
        <Link to={`/equipment/${item.id}${detailSearch}`} state={{ backTo }} className="mt-1 inline-block text-xs font-medium text-forest underline underline-offset-4">
          View details and book
        </Link>
      </div>
    </div>
  );
}
