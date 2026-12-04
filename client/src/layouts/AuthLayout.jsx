// Sign-in, registration and password help. A focused layout: brand, theme and a way back to
// Explore, without the app navigation, so the form (and the phone keyboard) has the screen.
// Phones: one column. Wide screens: the form beside a quiet brand panel that states what
// EquipShare actually does (no statistics, no stock imagery).
import { ArrowLeft, ClipboardCheck, QrCode, Search, Wallet } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { ThemeMenu } from '../components/ui/ThemeControls.jsx';

const FEATURES = [
  { icon: Search, text: 'Find tools, cameras, sound and outdoor gear from owners across Nepal.' },
  { icon: QrCode, text: 'Pickup and return are confirmed in person with a QR code.' },
  { icon: ClipboardCheck, text: 'The condition is recorded before and after every rental.' },
  { icon: Wallet, text: 'Rental fees and deposits are recorded on every booking.' },
];

export function BrandMark({ className = 'h-8 w-8 text-base' }) {
  return <span aria-hidden="true" className={`grid place-items-center rounded-control bg-forest font-bold text-on-primary ${className}`}>E</span>;
}

export default function AuthLayout() {
  return (
    <div className="relative flex min-h-dvh flex-col bg-paper">
      {/* A faint mist wash at the top; purely atmospheric, kept very low in contrast. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(60%_100%_at_50%_0%,rgb(var(--accent-tint)/0.9),transparent)]" />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 rounded-control text-lg font-semibold tracking-tight text-ink">
          <BrandMark />EquipShare
        </Link>
        <div className="ml-auto flex items-center gap-1">
          <Link to="/explore" className="inline-flex h-10 items-center gap-1.5 rounded-control px-3 text-sm text-sage transition-colors hover:bg-ink/5 hover:text-ink">
            <ArrowLeft aria-hidden="true" size={16} /><span className="hidden sm:inline">Explore equipment</span><span className="sm:hidden">Explore</span>
          </Link>
          <ThemeMenu />
        </div>
      </header>

      <main id="main" className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 items-start px-4 pb-10 pt-6 sm:px-6 sm:pt-10 lg:items-center lg:pt-6">
        <div className="grid w-full items-stretch gap-8 lg:grid-cols-[1fr_minmax(0,28rem)] lg:gap-12">
          <aside aria-label="About EquipShare" className="hidden flex-col justify-between rounded-dialog bg-brand-pine p-10 text-brand-mist lg:flex">
            <div>
              <p className="text-sm font-medium uppercase tracking-[0.14em] text-brand-sage">EquipShare</p>
              <h2 className="mt-4 max-w-md text-display-md text-white">Rent the right equipment from people nearby.</h2>
            </div>
            <ul className="mt-10 space-y-5">
              {FEATURES.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-3.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-control bg-white/10 text-brand-sage"><Icon aria-hidden="true" size={18} /></span>
                  <span className="pt-1.5 text-[0.95rem] leading-relaxed text-brand-mist">{text}</span>
                </li>
              ))}
            </ul>
          </aside>
          <div className="mx-auto w-full max-w-md lg:max-w-none">
            <Outlet />
          </div>
        </div>
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-xs text-sage sm:px-6">
        <Link to="/status" className="hover:text-ink">System status</Link>
      </footer>
    </div>
  );
}

// The frosted panel that holds each authentication form.
export function AuthPanel({ title, description, children, footer }) {
  return (
    <section className="glass rounded-dialog border p-6 shadow-overlay sm:p-8">
      <h1 className="text-display-sm text-ink">{title}</h1>
      {description && <p className="mt-2 text-sm leading-relaxed text-sage">{description}</p>}
      <div className="mt-6">{children}</div>
      {footer && <div className="mt-6 border-t border-line pt-5 text-sm text-sage">{footer}</div>}
    </section>
  );
}
