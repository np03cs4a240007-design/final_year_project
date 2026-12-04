// The public landing page ("/") for visitors who are not signed in. Everything on it is real:
// the search goes to the marketplace with the same filters the marketplace API understands,
// and the categories and featured listings come from the API. Signed-in people go straight to
// Explore, and old marketplace links that used "/" with filters are sent on to /explore.
import {
  ArrowRight, Camera, ClipboardCheck, Drill, HardHat, History, LayoutGrid, LogIn, Menu as MenuIcon, Package, PackageCheck,
  QrCode, ScrollText, Search, Speaker, Star, Tent, X, CalendarCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { listCategories, searchEquipment } from '../api/equipment.js';
import EquipmentCard from '../components/equipment/EquipmentCard.jsx';
import { inputClass } from '../components/form/TextField.jsx';
import Button, { buttonClass } from '../components/ui/Button.jsx';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/States.jsx';
import { ThemeMenu } from '../components/ui/ThemeControls.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { useAuth } from '../hooks/useAuth.js';
import { BrandMark } from '../layouts/AuthLayout.jsx';
import { NEPAL_PLACES } from '../utils/geo.js';
import { formatRate } from '../utils/listing.js';

const CATEGORY_ICONS = { 'power-tools': Drill, 'construction-equipment': HardHat, 'photography-gear': Camera, 'audio-equipment': Speaker, 'outdoor-equipment': Tent };
// Marketplace filters that old links may carry on "/".
const MARKETPLACE_KEYS = ['q', 'category', 'city', 'condition', 'minRate', 'maxRate', 'from', 'to', 'available', 'lat', 'lng', 'radiusKm', 'place', 'sort', 'page', 'view'];
// City filter values for the location choice ("Lalitpur (Patan)" -> "Lalitpur"); the marketplace
// matches them against each listing's city and area.
const CITIES = NEPAL_PLACES.map((place) => place.label.replace(/\s*\(.*\)$/, ''));

const STEPS = [
  { icon: Search, title: 'Discover equipment', text: 'Search by name, category or city, or look on the map for equipment near you.' },
  { icon: CalendarCheck, title: 'Request a booking', text: 'Choose your dates, see the full price and deposit, and send a request. The owner approves or declines it.' },
  { icon: QrCode, title: 'Collect with a QR code', text: 'At pickup the owner scans the code on your phone, and both of you can record the condition with photos.' },
  { icon: PackageCheck, title: 'Return and complete', text: 'The return is verified the same way. Once the payment records are settled, the rental is complete.' },
];

const TRUST = [
  { icon: ScrollText, title: 'Booking records', text: 'Every request, approval, cancellation and change is kept in the booking’s history.' },
  { icon: QrCode, title: 'QR-verified pickup and return', text: 'A one-time code is scanned in person; the time is recorded by the server, not typed in.' },
  { icon: ClipboardCheck, title: 'Condition reports', text: 'Renter and owner can each record the condition with photos before pickup and after return.' },
  { icon: History, title: 'Rental history', text: 'Current and past rentals stay visible to both sides, with their fee and deposit records.' },
  { icon: Star, title: 'Reviews', text: 'After a completed rental, the renter can review the equipment and the owner.' },
];

function Header() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  const links = [
    { to: '/explore', label: 'Explore' },
    { href: '#how-it-works', label: 'How it works' },
    { to: '/register?role=owner', label: 'List your equipment' },
  ];
  const linkClass = 'inline-flex h-10 items-center rounded-control px-3 text-sm text-sage transition-colors hover:bg-ink/5 hover:text-ink';
  return (
    <header className="glass sticky top-0 z-40 border-b">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 rounded-control text-lg font-semibold tracking-tight text-ink">
          <BrandMark />EquipShare
        </Link>
        <nav aria-label="Main" className="ml-4 hidden items-center gap-1 md:flex">
          {links.map((link) => (link.to
            ? <Link key={link.label} to={link.to} className={linkClass}>{link.label}</Link>
            : <a key={link.label} href={link.href} className={linkClass}>{link.label}</a>))}
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <ThemeMenu />
          <Link to="/login" className={`${linkClass} hidden text-ink sm:inline-flex`}>Sign in</Link>
          <Link to="/register" className={`${buttonClass({ size: 'sm' })} hidden sm:inline-flex`}>Get started</Link>
          <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls="landing-menu"
            aria-label={open ? 'Close menu' : 'Open menu'} className="grid h-10 w-10 place-items-center rounded-control text-ink hover:bg-ink/5 md:hidden">
            {open ? <X aria-hidden="true" size={20} /> : <MenuIcon aria-hidden="true" size={20} />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="landing-menu" aria-label="Menu" className="border-t border-line px-4 pb-4 pt-2 md:hidden">
          <ul className="space-y-1" onClick={(event) => { if (event.target.closest('a')) setOpen(false); }}>
            {links.map((link) => (
              <li key={link.label}>
                {link.to
                  ? <Link to={link.to} className="flex h-11 items-center rounded-control px-3 text-ink hover:bg-ink/5">{link.label}</Link>
                  : <a href={link.href} className="flex h-11 items-center rounded-control px-3 text-ink hover:bg-ink/5">{link.label}</a>}
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button to="/login" variant="secondary" icon={LogIn}>Sign in</Button>
            <Button to="/register">Get started</Button>
          </div>
        </nav>
      )}
    </header>
  );
}

function HeroSearch({ categories }) {
  const navigate = useNavigate();
  const [values, setValues] = useState({ q: '', category: '', city: '' });
  const set = (name) => (event) => setValues((v) => ({ ...v, [name]: event.target.value }));
  function submit(event) {
    event.preventDefault();
    const params = new URLSearchParams(Object.entries({ ...values, q: values.q.trim() }).filter(([, value]) => value));
    navigate(`/explore${params.size ? `?${params}` : ''}`);
  }
  const field = `${inputClass.replace('mt-1 ', '')} border-line`;
  return (
    <form onSubmit={submit} role="search" aria-label="Search equipment"
      className="glass mx-auto mt-8 grid max-w-5xl gap-2 rounded-dialog border p-2.5 shadow-overlay sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_auto]">
      <div className="relative sm:col-span-2 lg:col-span-1">
        <label htmlFor="hero-q" className="sr-only">What do you need?</label>
        <Search aria-hidden="true" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sage" />
        <input id="hero-q" type="search" value={values.q} onChange={set('q')} maxLength={100} enterKeyHint="search"
          placeholder="e.g. drill, camera, tent" className={`${field} pl-10`} />
      </div>
      <div>
        <label htmlFor="hero-category" className="sr-only">Category</label>
        <select id="hero-category" value={values.category} onChange={set('category')} className={field}>
          <option value="">All categories</option>
          {(categories ?? []).map((category) => <option key={category.slug} value={category.slug}>{category.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="hero-city" className="sr-only">Location</label>
        <select id="hero-city" value={values.city} onChange={set('city')} className={field}>
          <option value="">Anywhere in Nepal</option>
          {CITIES.map((city) => <option key={city} value={city}>{city}</option>)}
        </select>
      </div>
      <Button type="submit" size="lg" icon={Search} className="sm:col-span-2 lg:col-span-1">Explore equipment</Button>
    </form>
  );
}

// Category tile photo: a credited public-domain/CC0 photo shipped with the app
// (public/images/categories). If it is missing, the tile simply shows the icon and name.
function CategoryPhoto({ slug }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <div className="aspect-[4/3] overflow-hidden bg-surface-raised">
      <img src={`/images/categories/${slug}.jpg`} alt="" loading="lazy" onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
    </div>
  );
}

// Three real listings with photos, from the same API answer as "Recently listed". Nothing is
// shown when no listing has a photo yet (no stock imagery stands in for listings).
function HeroPhotos({ items }) {
  const withPhotos = (items ?? []).filter((item) => item.coverImage?.url).slice(0, 3);
  if (withPhotos.length < 3) return null;
  return (
    <ul aria-label="Equipment listed on EquipShare" className="hidden grid-cols-2 grid-rows-2 gap-3 md:grid md:h-[22rem] lg:h-[24rem]">
      {withPhotos.map((item, index) => (
        <li key={item.id} className={index === 0 ? 'row-span-2' : ''}>
          <Link to={`/equipment/${item.id}`} state={{ backTo: '/' }} className="group relative block h-full overflow-hidden rounded-card border border-line shadow-raised">
            <img src={item.coverImage.url} alt={item.title} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
            <span className="glass absolute inset-x-2 bottom-2 rounded-field border px-3 py-2 text-left text-xs">
              <span className="block truncate font-medium text-ink">{item.title}</span>
              <span className="text-sage">{formatRate(item.rentalRate, item.pricingUnit)} · {item.location.city}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SectionHeading({ id, eyebrow, title, children, action }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        {eyebrow && <p className="text-sm font-medium text-forest">{eyebrow}</p>}
        <h2 id={id} className="mt-1 text-display-sm text-ink sm:text-display-md">{title}</h2>
        {children && <p className="mt-2 text-sage">{children}</p>}
      </div>
      {action}
    </div>
  );
}

export default function LandingPage() {
  const auth = useAuth();
  const location = useLocation();
  const categories = useAsync((signal) => listCategories({ signal }), []);
  const featured = useAsync((signal) => searchEquipment({ sort: 'newest', pageSize: 8 }, { signal }), []);

  // Old marketplace links ("/?q=…", "/?view=map") keep working.
  const params = new URLSearchParams(location.search);
  if (MARKETPLACE_KEYS.some((key) => params.has(key))) {
    const toMap = params.get('view') === 'map';
    params.delete('view');
    return <Navigate to={`${toMap ? '/map' : '/explore'}${params.size ? `?${params}` : ''}`} replace />;
  }
  if (auth.status === 'authenticated') return <Navigate to="/explore" replace />;

  return (
    <div className="min-h-dvh bg-paper">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <Header />

      <main id="main">
        {/* 1–2. Hero with the working search. */}
        <section aria-labelledby="hero-heading" className="relative overflow-hidden">
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[28rem] bg-[radial-gradient(70%_90%_at_50%_0%,rgb(var(--accent-tint)/0.95),transparent)]" />
          <div className="relative mx-auto max-w-6xl px-4 pb-14 pt-12 sm:px-6 sm:pt-16 lg:pb-16 lg:pt-16">
            <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_1fr]">
              <div className="text-center lg:text-left">
                <p className="text-sm font-medium text-forest">Equipment rental across Nepal</p>
                <h1 id="hero-heading" className="mx-auto mt-3 max-w-3xl text-[2rem] font-semibold leading-[1.12] tracking-[-0.025em] text-ink sm:text-[2.6rem] lg:mx-0 lg:text-[3rem]">
                  Find what you need. Rent what you don’t own.
                </h1>
                <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-sage sm:text-lg lg:mx-0">
                  Discover useful equipment around you, rent what you need and share what you own.
                </p>
              </div>
              <HeroPhotos items={featured.data?.items} />
            </div>
            <HeroSearch categories={categories.data} />
            <p className="mt-4 text-center text-sm text-sage">
              Or <Link to="/map" className="font-medium text-forest underline-offset-4 hover:underline">browse equipment on the map</Link>
            </p>
          </div>
        </section>

        {/* 3. Categories from the API. */}
        <section aria-labelledby="categories-heading" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <SectionHeading id="categories-heading" title="Browse by category" />
          {categories.error && <ErrorState className="mt-6" title="Categories could not be loaded." error={categories.error} onRetry={categories.reload} />}
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {!categories.data && !categories.error && [0, 1, 2, 3, 4, 5].map((n) => <li key={n}><Skeleton className="h-24 rounded-card" /></li>)}
            {categories.data && [{ slug: '', name: 'All equipment' }, ...categories.data].map((category) => {
              const Icon = category.slug ? CATEGORY_ICONS[category.slug] ?? Package : LayoutGrid;
              return (
                <li key={category.slug || 'all'}>
                  <Link to={category.slug ? `/explore?category=${category.slug}` : '/explore'}
                    className="group flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-soft transition-colors hover:border-sage">
                    <CategoryPhoto slug={category.slug || 'all'} />
                    <span className="flex items-center gap-2 p-3 text-sm font-medium leading-snug text-ink">
                      <Icon aria-hidden="true" size={17} className="shrink-0 text-forest" />
                      <span className="group-hover:underline">{category.name}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        {/* 4. Featured: the newest active listings from the API. */}
        <section aria-labelledby="featured-heading" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <SectionHeading id="featured-heading" title="Recently listed"
            action={<Link to="/explore" className="inline-flex items-center gap-1.5 text-sm font-medium text-forest underline-offset-4 hover:underline">View all equipment <ArrowRight aria-hidden="true" size={16} /></Link>}>
            The newest equipment owners have published.
          </SectionHeading>
          <div className="mt-6">
            {featured.status === 'loading' && !featured.data && (
              <ul aria-hidden="true" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((n) => <li key={n}><Skeleton className="h-72 rounded-card" /></li>)}</ul>
            )}
            {featured.error && <ErrorState title="Listings could not be loaded." error={featured.error} onRetry={featured.reload} />}
            {featured.data && featured.data.items.length === 0 && (
              <EmptyState title="No equipment is listed yet." action={<Button to="/register?role=owner" variant="secondary">List your equipment</Button>}>
                Be the first to list something people nearby can rent.
              </EmptyState>
            )}
            {featured.data && featured.data.items.length > 0 && (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {/* Four on phones (a long scroll otherwise), all eight from small tablets up. */}
                {featured.data.items.map((item, index) => (
                  <EquipmentCard key={item.id} item={item} backTo="/" openText="Open for booking requests" className={index >= 4 ? 'hidden sm:block' : ''} />
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* 5. How it works. */}
        <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-20 border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <SectionHeading id="how-heading" eyebrow="How it works" title="From search to return, in four steps" />
            <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((step, index) => (
                <li key={step.title} className="rounded-card border border-line bg-paper p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-control bg-forest text-on-primary"><step.icon aria-hidden="true" size={19} /></span>
                    <span className="text-sm font-medium text-sage">Step {index + 1}</span>
                  </div>
                  <h3 className="mt-4 font-semibold text-ink">{step.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-sage">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 6. Owners. */}
        <section aria-labelledby="owners-heading" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="grid items-center gap-8 rounded-dialog bg-brand-pine p-8 sm:p-10 lg:grid-cols-[1.4fr_1fr]">
            <div>
              <p className="text-sm font-medium text-brand-sage">For equipment owners</p>
              <h2 id="owners-heading" className="mt-2 text-display-sm text-white sm:text-display-md">Your equipment can do more.</h2>
              <p className="mt-3 max-w-xl leading-relaxed text-brand-mist">
                List the tools, cameras or outdoor gear you rarely use. Set your price, deposit and pickup area, choose which booking
                requests to accept, and keep every rental’s records in one place.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 lg:justify-end">
              <Link to="/register?role=owner"
                className="inline-flex h-control-lg items-center gap-2 rounded-field bg-brand-sage px-5 font-medium text-brand-pine transition-colors hover:bg-brand-mist">
                List your equipment <ArrowRight aria-hidden="true" size={18} />
              </Link>
              <Link to="/login" className="inline-flex h-control-lg items-center rounded-field border border-white/25 px-5 font-medium text-white transition-colors hover:bg-white/10">
                Sign in
              </Link>
            </div>
          </div>
          <p className="mt-3 text-sm text-sage">You need an owner account to list equipment. Creating one is free.</p>
        </section>

        {/* 7. What the platform records (only what exists). */}
        <section aria-labelledby="trust-heading" className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
          <SectionHeading id="trust-heading" eyebrow="Transparent by design" title="Every rental leaves a clear record">
            EquipShare keeps the facts both sides need. It records payments and deposits made between you; it does not process money itself.
          </SectionHeading>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {TRUST.map((item) => (
              <li key={item.title} className="flex gap-3.5 rounded-card border border-line bg-surface p-5 shadow-soft">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-control bg-forest-tint text-forest"><item.icon aria-hidden="true" size={19} /></span>
                <div>
                  <h3 className="font-semibold text-ink">{item.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-sage">{item.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>

      {/* 8. Footer: only pages that exist. */}
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <Link to="/" className="flex items-center gap-2.5 text-base font-semibold text-ink"><BrandMark className="h-7 w-7 text-sm" />EquipShare</Link>
            <p className="mt-3 max-w-xs text-sage">Equipment sharing and rental management for Nepal. An academic project.</p>
            <p className="mt-2 max-w-xs text-xs text-sage">Sample listings and their photos are demonstration data. Photos: Wikimedia Commons, public domain and CC0.</p>
          </div>
          {[
            ['Discover', [['/explore', 'Explore equipment'], ['/map', 'Equipment map'], ['#how-it-works', 'How it works']]],
            ['Owners', [['/register?role=owner', 'List your equipment'], ['/login', 'Owner sign in']]],
            ['Account', [['/login', 'Sign in'], ['/register', 'Create an account'], ['/status', 'System status']]],
          ].map(([title, items]) => (
            <nav key={title} aria-label={title}>
              <h2 className="font-semibold text-ink">{title}</h2>
              <ul className="mt-3 space-y-2">
                {items.map(([to, label]) => (
                  <li key={label}>
                    {to.startsWith('#') ? <a href={to} className="text-sage hover:text-ink">{label}</a> : <Link to={to} className="text-sage hover:text-ink">{label}</Link>}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </footer>
    </div>
  );
}
