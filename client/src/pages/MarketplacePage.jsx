// Explore: the public equipment catalogue, as a list ("/explore") or a map ("/map"). All filtering,
// sorting, distances and paging happen on the server; the filters live in the URL so results
// can be shared, bookmarked and returned to. A chosen location is sent rounded to about
// 100 m and is not stored anywhere; listings appear at their approximate pickup area only.
//
// Layout: phones get a search bar, category chips and a toolbar whose Filters and Location
// buttons open sheets; wide screens get a filter sidebar beside the results.
import {
  Camera, Drill, HardHat, LayoutGrid, List, Map as MapIcon, MapPin, Package, Search, SlidersHorizontal, Speaker, Tent, X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { listCategories, mapEquipment, searchEquipment } from '../api/equipment.js';
import EquipmentImage from '../components/EquipmentImage.jsx';
import Pagination from '../components/Pagination.jsx';
import EquipmentCard from '../components/equipment/EquipmentCard.jsx';
import { inputClass } from '../components/form/TextField.jsx';
import EquipmentMap from '../components/map/EquipmentMap.jsx';
import { availabilityText } from '../components/map/ListingPreview.jsx';
import LocationChooser from '../components/map/LocationChooser.jsx';
import Sheet from '../components/ui/Sheet.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { formatDateRange, todayInNepal } from '../utils/format.js';
import { DEFAULT_RADIUS_KM, RADIUS_OPTIONS, formatDistance, roundForSearch } from '../utils/geo.js';
import { formatLocation, formatRate } from '../utils/listing.js';

const FILTER_KEYS = ['q', 'category', 'city', 'condition', 'minRate', 'maxRate', 'from', 'to', 'available', 'lat', 'lng', 'radiusKm', 'place'];
// Kept in the URL for the page only; never sent to the API.
const LOCAL_KEYS = new Set(['place']);
// Filters counted on the "Filters" button (search text, category and location have their own controls).
const PANEL_KEYS = ['city', 'condition', 'minRate', 'maxRate', 'from', 'available'];
const MONEY = /^\d{1,8}(\.\d{1,2})?$/;

const CATEGORY_ICONS = { 'power-tools': Drill, 'construction-equipment': HardHat, 'photography-gear': Camera, 'audio-equipment': Speaker, 'outdoor-equipment': Tent };

const readFilters = (searchParams) => Object.fromEntries(FILTER_KEYS.map((key) => [key, searchParams.get(key) ?? '']));
const apiParams = (filters) => Object.fromEntries(Object.entries(filters).filter(([key]) => !LOCAL_KEYS.has(key)));

function readNear(filters) {
  const latitude = Number(filters.lat);
  const longitude = Number(filters.lng);
  if (!filters.lat || !filters.lng || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude, radiusKm: Number(filters.radiusKm) || DEFAULT_RADIUS_KM, label: filters.place || 'the chosen point' };
}

// Client-side checks mirror the server's so mistakes are caught before a request.
function validateFilters(filters) {
  const errors = {};
  if (filters.minRate && !MONEY.test(filters.minRate.trim())) errors.minRate = 'Enter an amount in rupees, e.g. 500.';
  if (filters.maxRate && !MONEY.test(filters.maxRate.trim())) errors.maxRate = 'Enter an amount in rupees, e.g. 2000.';
  if (!errors.minRate && !errors.maxRate && filters.minRate && filters.maxRate && Number(filters.maxRate) < Number(filters.minRate)) {
    errors.maxRate = 'Must be at least the minimum price.';
  }
  if (Boolean(filters.from) !== Boolean(filters.to)) errors[filters.from ? 'to' : 'from'] = 'Choose both dates, or neither.';
  else if (filters.from && filters.from < todayInNepal()) errors.from = 'The start date cannot be in the past.';
  else if (filters.from && filters.to < filters.from) errors.to = 'Must be on or after the start date.';
  if (filters.available && !(filters.from && filters.to)) errors.available = 'Choose dates first.';
  return errors;
}

function ResultSkeleton() {
  return (
    <ul aria-hidden="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <li key={n} className="flex gap-3 rounded border border-line bg-surface p-2 sm:flex-col sm:p-0">
          <div className="aspect-[4/3] w-28 shrink-0 animate-pulse rounded bg-surface-raised sm:w-full" />
          <div className="flex-1 space-y-2 py-1 sm:p-3">
            <div className="h-4 w-3/4 animate-pulse rounded bg-surface-raised" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-surface-raised" />
            <div className="h-3 w-1/3 animate-pulse rounded bg-surface-raised" />
          </div>
        </li>
      ))}
    </ul>
  );
}

// The listings shown beside the map: the same results as the markers, as an ordinary list.
function MapResultList({ items, selectedId, onSelect, detailSearch, backTo }) {
  return (
    <ol className="divide-y divide-line rounded border border-line bg-surface text-sm" aria-label="Results on the map">
      {items.map((item) => {
        const availability = availabilityText(item);
        return (
          <li key={item.id} className={`flex gap-3 p-2.5 ${selectedId === item.id ? 'bg-forest-tint' : ''}`}>
            <div className="w-16 shrink-0"><EquipmentImage src={item.coverImage?.url} alt="" className="rounded" muted={item.availability.status === 'unavailable'} /></div>
            <div className="min-w-0 flex-1">
              <Link to={`/equipment/${item.id}${detailSearch}`} state={{ backTo }} className="font-medium hover:underline">{item.title}</Link>
              {item.isDemoData && <span className="ml-1 rounded border border-line px-1 text-[10px] uppercase tracking-wide text-sage">Demo</span>}
              <p>{formatRate(item.rentalRate, item.pricingUnit)}</p>
              <p className="text-xs text-sage">{formatLocation(item.location)}{item.distanceKm !== null && item.distanceKm !== undefined ? ` · ${formatDistance(item.distanceKm)}` : ''}</p>
              <p className={`text-xs ${availability.tone}`}>{availability.text}</p>
              <button type="button" onClick={() => onSelect(item.id)} className="mt-1 inline-flex min-h-8 items-center text-xs font-medium text-forest underline underline-offset-4">
                Show on map<span className="sr-only">: {item.title}</span>
              </button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Field({ id, label, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      {children}
      {error && <p id={`${id}-error`} className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

// The filter fields, used in the desktop sidebar and in the phone sheet.
function FilterFields({ idPrefix, draft, errors, onChange }) {
  const today = todayInNepal();
  const id = (name) => `${idPrefix}-${name}`;
  const invalid = (name) => (errors[name] ? { 'aria-invalid': 'true', 'aria-describedby': `${id(name)}-error` } : {});
  const cls = (name) => `${inputClass} ${errors[name] ? 'border-danger' : 'border-line'}`;
  return (
    <div className="space-y-4">
      <fieldset className="space-y-3">
        <legend className="text-xs font-semibold uppercase tracking-wide text-sage">Dates</legend>
        {/* Side by side in the phone sheet; stacked in the narrow desktop sidebar. */}
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
          <Field id={id('from')} label="From" error={errors.from}>
            <input id={id('from')} name="from" type="date" min={today} value={draft.from} onChange={onChange} {...invalid('from')} className={cls('from')} />
          </Field>
          <Field id={id('to')} label="To" error={errors.to}>
            <input id={id('to')} name="to" type="date" min={draft.from || today} value={draft.to} onChange={onChange} {...invalid('to')} className={cls('to')} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="available" checked={draft.available === 'true'} onChange={onChange} className="h-4 w-4 accent-forest"
            {...invalid('available')} />
          Only show equipment available for these dates
        </label>
        {errors.available && <p id={`${id('available')}-error`} className="text-xs text-danger">{errors.available}</p>}
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="text-xs font-semibold uppercase tracking-wide text-sage">Price per day (Rs.)</legend>
        <div className="grid grid-cols-2 gap-2">
          <Field id={id('minRate')} label="Minimum" error={errors.minRate}>
            <input id={id('minRate')} name="minRate" inputMode="numeric" value={draft.minRate} onChange={onChange} placeholder="Any" {...invalid('minRate')} className={cls('minRate')} />
          </Field>
          <Field id={id('maxRate')} label="Maximum" error={errors.maxRate}>
            <input id={id('maxRate')} name="maxRate" inputMode="numeric" value={draft.maxRate} onChange={onChange} placeholder="Any" {...invalid('maxRate')} className={cls('maxRate')} />
          </Field>
        </div>
      </fieldset>
      <Field id={id('condition')} label="Condition">
        <select id={id('condition')} name="condition" value={draft.condition} onChange={onChange} className={cls('condition')}>
          <option value="">Any condition</option>
          <option value="new">New only</option>
          <option value="new,excellent">Excellent or better</option>
          <option value="new,excellent,good">Good or better</option>
        </select>
      </Field>
      <Field id={id('city')} label="City or area">
        <input id={id('city')} name="city" value={draft.city} onChange={onChange} maxLength={80} placeholder="e.g. Lalitpur" className={cls('city')} />
      </Field>
    </div>
  );
}

export default function MarketplacePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const applied = readFilters(searchParams);
  const sort = searchParams.get('sort') ?? '';
  const page = Number(searchParams.get('page')) || 1;
  const view = location.pathname === '/map' ? 'map' : 'list';
  const near = readNear(applied);

  const [draft, setDraft] = useState(applied);
  const [errors, setErrors] = useState({});
  const [sheet, setSheet] = useState(null); // 'filters' | 'location' | null
  const [selectedId, setSelectedId] = useState(null);
  useEffect(() => setDraft(readFilters(searchParams)), [searchParams]);

  const categories = useAsync((signal) => listCategories({ signal }), []);
  const results = useAsync(
    (signal) => (view === 'map'
      ? mapEquipment({ ...apiParams(applied), sort }, { signal })
      : searchEquipment({ ...apiParams(applied), sort, page, pageSize: 12 }, { signal })),
    [view, searchParams.toString()],
  );

  // Older links used /?view=map.
  if (searchParams.get('view') === 'map' && view === 'list') {
    const params = new URLSearchParams(searchParams);
    params.delete('view');
    return <Navigate to={`/map${params.size ? `?${params}` : ''}`} replace />;
  }

  // Writes filters to the URL. Changing filters always returns to page 1.
  function update(next, { keepPage = false, nextView = view } = {}) {
    const params = new URLSearchParams();
    for (const key of [...FILTER_KEYS, 'sort']) if (next[key]) params.set(key, String(next[key]).trim());
    if (keepPage && next.page > 1) params.set('page', String(next.page));
    navigate(`${nextView === 'map' ? '/map' : '/explore'}${params.size ? `?${params}` : ''}`);
  }

  function chooseLocation(point) {
    setSheet(null);
    setSelectedId(null);
    // Around a point the nearest come first, so an earlier sort choice is dropped.
    update({
      ...applied, lat: roundForSearch(point.latitude), lng: roundForSearch(point.longitude),
      radiusKm: applied.radiusKm || DEFAULT_RADIUS_KM, place: point.label, sort: '',
    });
  }
  const clearLocation = () => update({ ...applied, lat: '', lng: '', radiusKm: '', place: '', sort: sort === 'distance' ? '' : sort });

  function applyFilters(event) {
    event?.preventDefault();
    const found = validateFilters(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSheet(null);
    update({ ...draft, sort });
  }

  const setDraftField = (event) => {
    const { name } = event.target;
    const value = event.target.type === 'checkbox' ? (event.target.checked ? 'true' : '') : event.target.value;
    setDraft((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => ({ ...previous, [name]: undefined }));
  };

  const data = results.data;
  const hasAnyFilter = FILTER_KEYS.some((key) => applied[key]);
  const panelCount = PANEL_KEYS.filter((key) => applied[key]).length;
  const effectiveSort = data?.filters.sort ?? (sort || (near ? 'distance' : applied.q ? 'relevance' : 'newest'));
  const detailSearch = applied.from && applied.to ? `?${new URLSearchParams({ from: applied.from, to: applied.to })}` : '';
  const backTo = `${location.pathname}${location.search}`;
  const serverFieldErrors = results.error?.code === 'VALIDATION_ERROR' ? results.error.details ?? [] : [];
  const nextRadius = near ? RADIUS_OPTIONS.find((km) => km > near.radiusKm) : null;
  const sortOptions = [
    ...(near ? [{ value: 'distance', label: 'Nearest first' }] : []),
    ...(applied.q ? [{ value: 'relevance', label: 'Best match' }] : []),
    { value: 'newest', label: 'Newest first' },
    { value: 'price_asc', label: 'Price: low to high' },
    { value: 'price_desc', label: 'Price: high to low' },
  ];
  const toolButton = 'inline-flex h-10 shrink-0 items-center gap-2 rounded border px-3 text-sm';

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{view === 'map' ? 'Equipment on the map' : 'Explore equipment'}</h1>
        <p className="text-sm text-sage" aria-live="polite">
          {data
            ? `${data.total} listing${data.total === 1 ? '' : 's'}${view === 'map' ? ' on the map' : ''}${near ? ` within ${near.radiusKm} km` : ''}${applied.from && applied.to ? ` · checked for ${formatDateRange(applied.from, applied.to)}` : ''}`
            : ' '}
        </p>
      </div>

      <form onSubmit={applyFilters} noValidate role="search" aria-label="Search equipment" className="mt-3 flex gap-2">
        <div className="relative min-w-0 flex-1">
          <label htmlFor="q" className="sr-only">Search equipment</label>
          <Search aria-hidden="true" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sage" />
          <input id="q" name="q" type="search" value={draft.q} onChange={setDraftField} maxLength={100} enterKeyHint="search"
            placeholder="Drills, cameras, PA systems…" className={`${inputClass.replace('mt-1 ', '')} h-11 border-line pl-10`} />
        </div>
        <button type="submit" className="h-11 shrink-0 rounded bg-forest px-4 font-medium text-on-primary hover:bg-forest-dark">Search</button>
      </form>

      <nav aria-label="Categories" className="-mx-4 mt-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
        <ul className="flex min-w-max gap-2 pb-1">
          {[{ slug: '', name: 'All' }, ...(categories.data ?? [])].map((category) => {
            const active = applied.category === category.slug;
            const Icon = category.slug ? CATEGORY_ICONS[category.slug] ?? Package : LayoutGrid;
            return (
              <li key={category.slug || 'all'}>
                <button type="button" aria-pressed={active} onClick={() => update({ ...applied, category: category.slug, sort })}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm ${active ? 'border-forest bg-forest-tint font-medium text-forest' : 'border-line bg-surface text-ink hover:border-sage'}`}>
                  <Icon aria-hidden="true" size={15} />{category.name}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Toolbar: filters (phones), location, sort and view. */}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-line pb-3">
        <button type="button" onClick={() => setSheet('filters')} className={`${toolButton} lg:hidden ${panelCount ? 'border-forest text-forest' : 'border-line bg-surface'}`}>
          <SlidersHorizontal aria-hidden="true" size={16} />Filters{panelCount ? ` (${panelCount})` : ''}
        </button>
        <div className={`flex h-10 min-w-0 max-w-full items-center rounded border ${near ? 'border-forest text-forest' : 'border-line bg-surface'}`}>
          <button type="button" onClick={() => setSheet('location')} className="inline-flex h-full min-w-0 items-center gap-2 px-3 text-sm">
            <MapPin aria-hidden="true" size={16} className="shrink-0" />
            <span className="truncate">{near ? `Within ${near.radiusKm} km of ${near.label}` : 'Any location'}</span>
          </button>
          {near && (
            <button type="button" onClick={clearLocation} aria-label="Clear the location" className="grid h-full w-9 shrink-0 place-items-center border-l border-forest/40 hover:bg-forest-tint">
              <X aria-hidden="true" size={15} />
            </button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label htmlFor="sort" className="sr-only">Sort</label>
          <select id="sort" value={effectiveSort} onChange={(event) => update({ ...applied, sort: event.target.value })}
            className="h-10 rounded border border-line bg-surface px-2 text-sm">
            {sortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <div role="group" aria-label="View" className="flex overflow-hidden rounded border border-line">
            {[['list', 'List', List], ['map', 'Map', MapIcon]].map(([value, label, Icon]) => (
              <button key={value} type="button" aria-pressed={view === value}
                onClick={() => { setSelectedId(null); update({ ...applied, sort }, { nextView: value }); }}
                className={`inline-flex h-10 items-center gap-1.5 px-3 text-sm ${view === value ? 'bg-forest font-medium text-on-primary' : 'bg-surface text-ink hover:bg-surface-raised'}`}>
                <Icon aria-hidden="true" size={16} /><span className="hidden sm:inline">{label}</span><span className="sr-only sm:hidden">{label} view</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 lg:grid lg:grid-cols-[15rem_1fr] lg:gap-6">
        {/* Wide screens: filters beside the results. */}
        <aside aria-label="Filters" className="hidden lg:block">
          <form onSubmit={applyFilters} noValidate className="sticky top-24 space-y-4 rounded border border-line bg-surface p-4">
            <FilterFields idPrefix="side" draft={draft} errors={errors} onChange={setDraftField} />
            <div className="flex items-center gap-3">
              <button type="submit" className="h-10 flex-1 rounded bg-forest px-3 text-sm font-medium text-on-primary hover:bg-forest-dark">Apply filters</button>
              {hasAnyFilter && <button type="button" onClick={() => update({}, { nextView: view })} className="text-sm text-sage underline underline-offset-4 hover:text-ink">Clear all</button>}
            </div>
          </form>
        </aside>

        <div className="min-w-0" aria-busy={results.status === 'loading'}>
          {results.status === 'loading' && !data && (view === 'map'
            ? <div aria-hidden="true" className="h-[60vh] min-h-[22rem] animate-pulse rounded bg-surface-raised" />
            : <ResultSkeleton />)}

          {results.status === 'error' && (
            <div role="alert" className="rounded border border-line bg-surface p-4">
              <p className="font-medium text-danger">{serverFieldErrors.length > 0 ? 'Some filters in this link are not valid.' : 'Listings could not be loaded.'}</p>
              {serverFieldErrors.length > 0 ? (
                <ul className="mt-1 list-disc pl-5 text-sm text-sage">
                  {serverFieldErrors.map((detail) => <li key={`${detail.field}-${detail.message}`}>{detail.message}</li>)}
                </ul>
              ) : <p className="mt-1 text-sm text-sage">{results.error.message}</p>}
              <div className="mt-3 flex gap-4 text-sm font-medium">
                {serverFieldErrors.length > 0
                  ? <button type="button" onClick={() => update({})} className="text-forest underline underline-offset-4">Clear filters</button>
                  : <button type="button" onClick={results.reload} className="text-forest underline underline-offset-4">Try again</button>}
              </div>
            </div>
          )}

          {results.status !== 'error' && data && data.items.length === 0 && (
            <div className="rounded border border-dashed border-line p-6">
              {near ? (
                <>
                  <p className="font-medium">No equipment within {near.radiusKm} km of {near.label} matches your search.</p>
                  <p className="mt-1 text-sm text-sage">
                    Only listings whose owners have set a pickup point can be found by distance.
                    {view === 'map' && data.withoutLocation > 0 ? ` ${data.withoutLocation} matching listing${data.withoutLocation === 1 ? ' has' : 's have'} no pickup point yet.` : ''}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-4 text-sm font-medium">
                    {nextRadius && <button type="button" onClick={() => update({ ...applied, radiusKm: nextRadius, sort })} className="text-forest underline underline-offset-4">Search within {nextRadius} km</button>}
                    <button type="button" onClick={clearLocation} className="text-forest underline underline-offset-4">Search anywhere</button>
                  </div>
                </>
              ) : (
                <>
                  <p className="font-medium">
                    {view === 'map' && data.withoutLocation > 0 ? 'None of the matching listings has a pickup point on the map yet.'
                      : hasAnyFilter ? 'No equipment matches your search.' : 'No equipment is listed yet.'}
                  </p>
                  <p className="mt-1 text-sm text-sage">
                    {view === 'map' && data.withoutLocation > 0 ? `${data.withoutLocation} listing${data.withoutLocation === 1 ? ' matches' : 's match'} in the list view.`
                      : hasAnyFilter ? 'Try fewer words, another category, a wider price range or different dates.' : 'Own equipment you rarely use? List it and earn from it.'}
                  </p>
                  {view === 'map' && data.withoutLocation > 0
                    ? <button type="button" onClick={() => update({ ...applied, sort }, { nextView: 'list' })} className="mt-3 text-sm font-medium text-forest underline underline-offset-4">Open the list view</button>
                    : hasAnyFilter
                      ? <button type="button" onClick={() => update({})} className="mt-3 text-sm font-medium text-forest underline underline-offset-4">Clear all filters</button>
                      : <Link to="/register?role=owner" className="mt-3 inline-block text-sm font-medium text-forest underline underline-offset-4">List your equipment</Link>}
                </>
              )}
            </div>
          )}

          {view === 'map' && results.status !== 'error' && data && data.items.length > 0 && (
            <div className={results.status === 'loading' ? 'opacity-60' : ''}>
              {(data.withoutLocation > 0 || data.truncated) && (
                <p className="mb-3 text-sm text-sage">
                  {data.truncated && `Showing the first ${data.items.length} of ${data.total}; narrow the search to see the rest. `}
                  {data.withoutLocation > 0 && (
                    <>
                      {data.withoutLocation} matching listing{data.withoutLocation === 1 ? ' has' : 's have'} no pickup point, so {data.withoutLocation === 1 ? 'it is' : 'they are'} not on the map.{' '}
                      {!near && <button type="button" onClick={() => update({ ...applied, sort }, { nextView: 'list' })} className="font-medium text-forest underline underline-offset-4">See all in the list view</button>}
                    </>
                  )}
                </p>
              )}
              <div className="grid gap-4 xl:grid-cols-[1fr_20rem]">
                <EquipmentMap
                  className="h-[55vh] min-h-[20rem] rounded lg:h-[68vh]"
                  items={data.items}
                  origin={near}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onPickPoint={(point) => chooseLocation({ ...point, label: 'the point you chose on the map' })}
                  detailSearch={detailSearch}
                  backTo={backTo}
                />
                <div className="xl:max-h-[68vh] xl:overflow-y-auto">
                  <MapResultList items={data.items} selectedId={selectedId} onSelect={setSelectedId} detailSearch={detailSearch} backTo={backTo} />
                </div>
              </div>
              <p className="mt-2 text-xs text-sage">
                Markers show approximate pickup areas (within about 1 km), and distances are measured to them. The exact pickup point is shared with the renter once the owner confirms a booking. Click the map to search around a point.
              </p>
            </div>
          )}

          {view === 'list' && results.status !== 'error' && data && data.items.length > 0 && (
            <div className={results.status === 'loading' ? 'opacity-60' : ''}>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {data.items.map((item) => <EquipmentCard key={item.id} item={item} detailSearch={detailSearch} backTo={backTo} />)}
              </ul>
              <div className="mt-6">
                <Pagination page={data.page} totalPages={data.totalPages}
                  onChange={(next) => { update({ ...applied, sort, page: next }, { keepPage: true }); window.scrollTo({ top: 0 }); }} />
              </div>
            </div>
          )}
        </div>
      </div>

      <Sheet open={sheet === 'filters'} title="Filters" onClose={() => { setSheet(null); setDraft(readFilters(searchParams)); setErrors({}); }}
        footer={(
          <div className="flex items-center gap-3">
            {hasAnyFilter && <button type="button" onClick={() => { setSheet(null); update({}); }} className="text-sm text-sage underline underline-offset-4">Clear all</button>}
            <button type="button" onClick={applyFilters} className="ml-auto h-11 rounded bg-forest px-5 font-medium text-on-primary hover:bg-forest-dark">Show results</button>
          </div>
        )}>
        <form onSubmit={applyFilters} noValidate>
          <FilterFields idPrefix="sheet" draft={draft} errors={errors} onChange={setDraftField} />
        </form>
      </Sheet>

      <Sheet open={sheet === 'location'} title="Location" onClose={() => setSheet(null)}>
        {near && (
          <div className="mb-4 rounded border border-line p-3 text-sm">
            <label htmlFor="radiusKm" className="block font-medium">Distance from {near.label}</label>
            <select id="radiusKm" value={near.radiusKm} onChange={(event) => { setSheet(null); update({ ...applied, radiusKm: event.target.value, sort }); }}
              className={`${inputClass} border-line`}>
              {RADIUS_OPTIONS.map((km) => <option key={km} value={km}>Within {km} km</option>)}
            </select>
            <button type="button" onClick={() => { setSheet(null); clearLocation(); }} className="mt-2 text-sm text-forest underline underline-offset-4">Search anywhere instead</button>
          </div>
        )}
        <LocationChooser compact onChoose={chooseLocation} />
        <p className="mt-3 text-xs text-sage">Your location is used only for this search and is not saved. Listings show only their approximate pickup area.</p>
      </Sheet>
    </div>
  );
}
