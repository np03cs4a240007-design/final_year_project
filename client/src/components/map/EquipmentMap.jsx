// Search results on a map. Each marker is a listing's APPROXIMATE pickup area (the server
// never sends exact points); listings in the same area share one marker. Markers are
// focusable and open with Enter; the page shows the same results as a list beside the map.
import L from 'leaflet';
import { useEffect, useMemo, useRef } from 'react';
import { Circle, Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import { DEFAULT_CENTER, groupByPoint } from '../../utils/geo.js';
import BaseMap from './BaseMap.jsx';
import ListingPreview from './ListingPreview.jsx';

const pinIcon = (count, { muted, active }) => L.divIcon({
  className: '',
  html: `<span class="es-pin${muted ? ' es-pin-muted' : ''}${active ? ' es-pin-active' : ''}">${count > 1 ? count : ''}</span>`,
  iconSize: [32, 32],
  iconAnchor: [16, 16],
  popupAnchor: [0, -14],
});
const originIcon = L.divIcon({ className: '', html: '<span class="es-origin"></span>', iconSize: [16, 16], iconAnchor: [8, 8] });

// Fits the view to the search area or the results whenever they change.
function FitView({ groups, origin }) {
  const map = useMap();
  const signature = `${origin?.latitude},${origin?.longitude},${origin?.radiusKm}|${groups.map((g) => g.key).join(';')}`;
  useEffect(() => {
    if (origin) {
      const bounds = L.latLng(origin.latitude, origin.longitude).toBounds(origin.radiusKm * 2000);
      map.fitBounds(bounds, { padding: [16, 16] });
    } else if (groups.length > 0) {
      map.fitBounds(L.latLngBounds(groups.map((g) => [g.point.latitude, g.point.longitude])), { padding: [32, 32], maxZoom: 14 });
    }
    // signature summarises groups and origin
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function ClickToChoose({ onPick }) {
  useMapEvents({ click: (event) => onPick?.({ latitude: event.latlng.lat, longitude: event.latlng.lng }) });
  return null;
}

export default function EquipmentMap({ items, origin, selectedId, onSelect, onPickPoint, detailSearch, backTo, className }) {
  const groups = useMemo(() => groupByPoint(items), [items]);
  const markerRefs = useRef(new Map());

  // Opening a listing from the list opens its marker's popup.
  useEffect(() => {
    if (!selectedId) return;
    const group = groups.find((g) => g.items.some((item) => item.id === selectedId));
    markerRefs.current.get(group?.key)?.openPopup();
  }, [selectedId, groups]);

  return (
    <BaseMap
      className={className}
      center={origin ?? DEFAULT_CENTER}
      label="Map of equipment pickup areas. The list of the same results follows the map."
      fallbackText="The list of results still works."
    >
      <FitView groups={groups} origin={origin} />
      {onPickPoint && <ClickToChoose onPick={onPickPoint} />}
      {origin && (
        <>
          <Circle center={[origin.latitude, origin.longitude]} radius={origin.radiusKm * 1000}
            pathOptions={{ className: 'es-area', weight: 1, fillOpacity: 0.04 }} />
          <Marker position={[origin.latitude, origin.longitude]} icon={originIcon} keyboard={false} interactive={false} />
        </>
      )}
      {groups.map((group) => {
        const allUnavailable = group.items.every((item) => item.availability.status === 'unavailable');
        const active = group.items.some((item) => item.id === selectedId);
        const names = group.items.map((item) => item.title).join(', ');
        return (
          <Marker
            key={group.key}
            ref={(marker) => { if (marker) markerRefs.current.set(group.key, marker); else markerRefs.current.delete(group.key); }}
            position={[group.point.latitude, group.point.longitude]}
            icon={pinIcon(group.items.length, { muted: allUnavailable, active })}
            title={group.items.length > 1 ? `${group.items.length} listings: ${names}` : names}
            alt={group.items.length > 1 ? `${group.items.length} listings in this area` : names}
            eventHandlers={{ click: () => onSelect?.(group.items[0].id) }}
          >
            <Popup maxWidth={260}>
              {group.items.length > 1 && <p className="mb-2 text-xs text-sage">{group.items.length} listings in this approximate area</p>}
              <ul className="max-h-72 space-y-3 overflow-y-auto">
                {group.items.map((item) => (
                  <li key={item.id}><ListingPreview item={item} detailSearch={detailSearch} backTo={backTo} /></li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] text-sage">Approximate area. The exact pickup point is shared once a booking is confirmed.</p>
            </Popup>
          </Marker>
        );
      })}
    </BaseMap>
  );
}
