// A small map of where to pick up. With `approx` it draws the approximate area as a circle
// (public listing pages, unconfirmed bookings); with `exact` it pins the agreed point
// (confirmed bookings, the owner's own listing). Text alongside always says the same thing.
import L from 'leaflet';
import { Circle, Marker } from 'react-leaflet';
import BaseMap from './BaseMap.jsx';

const pinIcon = L.divIcon({ className: '', html: '<span class="es-pin"></span>', iconSize: [32, 32], iconAnchor: [16, 16] });

export default function PickupMap({ approx, exact, label, className = 'h-56' }) {
  const point = exact ?? approx;
  if (!point) return null;
  return (
    <BaseMap className={className} center={point} zoom={exact ? 16 : 14} label={label} fallbackText="The written location is shown alongside.">
      {exact
        ? <Marker position={[exact.latitude, exact.longitude]} icon={pinIcon} title="Pickup point" alt="Pickup point" />
        : <Circle center={[approx.latitude, approx.longitude]} radius={(approx.precisionKm ?? 0.8) * 1000}
            pathOptions={{ className: 'es-area', weight: 1, fillOpacity: 0.12 }} />}
    </BaseMap>
  );
}
