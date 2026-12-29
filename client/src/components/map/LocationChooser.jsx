// Choosing "where" for a nearby search or a pickup point:
// - "Use my location" asks the browser, which asks the person; nothing happens before they
//   press the button, and a refusal is explained with the alternatives;
// - place search (through the EquipShare server; results only from the provider);
// - a list of city centres, which always works;
// - and, where a map is shown, clicking the map (handled by the map itself).
// onChoose({ latitude, longitude, label, source }) receives the chosen point.
import { useId, useState } from 'react';
import { searchPlaces } from '../../api/places.js';
import { NEPAL_PLACES, geolocationErrorMessage, insideServiceArea } from '../../utils/geo.js';
import { inputClass } from '../form/TextField.jsx';

export default function LocationChooser({ onChoose, locateLabel = 'Use my location', compact = false }) {
  const id = useId();
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState({ status: 'idle', results: [], error: null, attribution: null, searched: '' });

  function locate() {
    setLocateError(null);
    if (!window.isSecureContext) return setLocateError(geolocationErrorMessage('insecure'));
    if (!('geolocation' in navigator)) return setLocateError(geolocationErrorMessage('unsupported'));
    setLocating(true);
    return navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const { latitude, longitude } = position.coords;
        if (!insideServiceArea(latitude, longitude)) {
          setLocateError('Your location appears to be outside Nepal, where EquipShare operates. Search for a place or pick a city instead.');
          return;
        }
        onChoose({ latitude, longitude, label: 'your location', source: 'device' });
      },
      (error) => {
        setLocating(false);
        setLocateError(geolocationErrorMessage(error.code));
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
    );
  }

  async function runSearch() {
    const text = query.trim();
    if (text.length < 3) {
      setSearch({ status: 'error', results: [], error: 'Type at least 3 characters.', attribution: null, searched: text });
      return;
    }
    setSearch((previous) => ({ ...previous, status: 'loading', error: null }));
    try {
      const data = await searchPlaces(text);
      setSearch({ status: 'done', results: data.results, error: null, attribution: data.attribution, searched: text });
    } catch (error) {
      setSearch({ status: 'error', results: [], error: error.message, attribution: null, searched: text });
    }
  }

  return (
    <div className={`grid gap-3 ${compact ? '' : 'sm:grid-cols-[auto_1fr_auto] sm:items-end'}`}>
      <div>
        <button type="button" onClick={locate} disabled={locating}
          className="w-full whitespace-nowrap rounded border border-forest px-3 py-2 text-sm font-medium text-forest hover:bg-forest-tint disabled:opacity-60 sm:w-auto">
          {locating ? 'Finding your location…' : locateLabel}
        </button>
      </div>

      <div>
        <label htmlFor={`${id}-place`} className="block text-xs font-medium text-sage">Search for a place in Nepal</label>
        <div className="mt-1 flex gap-2">
          <input id={`${id}-place`} type="search" value={query} maxLength={120} placeholder="e.g. Jawalakhel, Lalitpur"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); runSearch(); } }}
            className={`${inputClass.replace('mt-1 ', '')} min-w-0 border-line text-sm`} />
          <button type="button" onClick={runSearch} disabled={search.status === 'loading'}
            className="shrink-0 rounded border border-line bg-surface px-3 py-2 text-sm font-medium hover:border-forest disabled:opacity-60">
            {search.status === 'loading' ? 'Searching…' : 'Find'}
          </button>
        </div>
      </div>

      <div>
        <label htmlFor={`${id}-city`} className="block text-xs font-medium text-sage">Or choose a city</label>
        <select id={`${id}-city`} value="" className={`${inputClass} border-line text-sm`}
          onChange={(event) => {
            const place = NEPAL_PLACES[Number(event.target.value)];
            if (place) onChoose({ ...place, source: 'city' });
          }}>
          <option value="">Choose a city…</option>
          {NEPAL_PLACES.map((place, index) => <option key={place.label} value={index}>{place.label}</option>)}
        </select>
      </div>

      <div className={compact ? '' : 'sm:col-span-3'} aria-live="polite">
        {locateError && <p role="alert" className="text-sm text-warn">{locateError}</p>}
        {search.status === 'error' && <p role="alert" className="text-sm text-danger">{search.error}</p>}
        {search.status === 'done' && search.results.length === 0 && (
          <p className="text-sm text-sage">No places in Nepal were found for “{search.searched}”. Try another spelling or a nearby town.</p>
        )}
        {search.status === 'done' && search.results.length > 0 && (
          <div>
            <ul className="divide-y divide-line border border-line bg-surface text-sm" aria-label="Places found">
              {search.results.map((place) => (
                <li key={`${place.latitude},${place.longitude},${place.label}`}>
                  <button type="button" className="block w-full px-3 py-2 text-left hover:bg-forest-tint"
                    onClick={() => {
                      onChoose({ latitude: place.latitude, longitude: place.longitude, label: place.label.split(',').slice(0, 2).join(','), source: 'search' });
                      setSearch({ status: 'idle', results: [], error: null, attribution: null, searched: '' });
                    }}>
                    {place.label}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11px] text-sage">{search.attribution}</p>
          </div>
        )}
      </div>
    </div>
  );
}
