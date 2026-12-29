// The owner sets a listing's pickup point: click the map or drag the pin, type the
// coordinates, search for a place, or use the device's location (asked only on request).
// value: { latitude: string, longitude: string }; onChange(next) receives strings too, so the
// fields can hold what the owner is typing; the form validates before saving.
import L from 'leaflet';
import { useEffect, useMemo } from 'react';
import { Marker, useMap, useMapEvents } from 'react-leaflet';
import { DEFAULT_CENTER, insideServiceArea } from '../../utils/geo.js';
import TextField from '../form/TextField.jsx';
import BaseMap from './BaseMap.jsx';
import LocationChooser from './LocationChooser.jsx';

const pinIcon = L.divIcon({ className: '', html: '<span class="es-pin"></span>', iconSize: [32, 32], iconAnchor: [16, 16] });
const fixed = (value) => String(Math.round(value * 1e6) / 1e6);

function ClickToPlace({ onPlace }) {
  useMapEvents({ click: (event) => onPlace(event.latlng.lat, event.latlng.lng) });
  return null;
}

function FollowPoint({ point }) {
  const map = useMap();
  const key = point ? `${point.latitude},${point.longitude}` : '';
  useEffect(() => {
    if (point && !map.getBounds().contains([point.latitude, point.longitude])) map.setView([point.latitude, point.longitude], Math.max(map.getZoom(), 15));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function PickupPointPicker({ value, onChange, errors = {} }) {
  const point = useMemo(() => {
    const latitude = Number(value.latitude);
    const longitude = Number(value.longitude);
    return value.latitude !== '' && value.longitude !== '' && Number.isFinite(latitude) && Number.isFinite(longitude) && insideServiceArea(latitude, longitude)
      ? { latitude, longitude } : null;
  }, [value.latitude, value.longitude]);
  const place = (latitude, longitude) => onChange({ latitude: fixed(latitude), longitude: fixed(longitude) });

  return (
    <div className="space-y-3">
      <p className="border-l-2 border-line pl-2 text-sm text-sage">
        Renters browsing see only an approximate area of about 1 km, never this point. The exact point and the pickup address
        are shared with a renter once you confirm their booking. Choose a place you are happy to meet at; it does not have to be your home.
      </p>
      <BaseMap className="h-72" center={point ?? DEFAULT_CENTER} zoom={point ? 16 : 12}
        label="Map for choosing the pickup point. Click to place the pin, or enter the coordinates below."
        fallbackText="You can still type the coordinates below.">
        <ClickToPlace onPlace={place} />
        <FollowPoint point={point} />
        {point && (
          <Marker position={[point.latitude, point.longitude]} icon={pinIcon} draggable title="Pickup point (drag to move)" alt="Pickup point"
            eventHandlers={{ dragend: (event) => { const { lat, lng } = event.target.getLatLng(); place(lat, lng); } }} />
        )}
      </BaseMap>
      <LocationChooser compact locateLabel="Use this device's location" onChoose={(chosen) => place(chosen.latitude, chosen.longitude)} />
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
        <TextField id="pickupLatitude" label="Latitude" inputMode="decimal" placeholder="e.g. 27.672700"
          value={value.latitude} onChange={(event) => onChange({ ...value, latitude: event.target.value })} error={errors.latitude} />
        <TextField id="pickupLongitude" label="Longitude" inputMode="decimal" placeholder="e.g. 85.313600"
          value={value.longitude} onChange={(event) => onChange({ ...value, longitude: event.target.value })} error={errors.longitude} />
        {(value.latitude || value.longitude) && (
          <button type="button" onClick={() => onChange({ latitude: '', longitude: '' })}
            className="text-left text-sm font-medium text-danger hover:underline sm:mt-9">
            Remove point
          </button>
        )}
      </div>
      {!value.latitude && !value.longitude && (
        <p className="text-sm text-sage">No pickup point yet. Without one, the listing appears in the list view but not on the map or in nearby searches.</p>
      )}
    </div>
  );
}
