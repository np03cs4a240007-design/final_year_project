// The application shell.
// - Wide screens (lg+): a plain header with the main destinations, "List equipment", the theme
//   menu and the account menu.
// - Phones and tablets: a slim top bar (brand, list action, theme) and a fixed bottom bar with
//   the main destinations, within thumb reach. Content is padded so the bar never covers it,
//   and the bar respects the device's safe area (home indicator).
// The destinations depend on the role (see navigation.js); the API enforces every permission.
import { LogOut } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import Menu, { menuItemClass } from '../components/ui/Menu.jsx';
import { ThemeMenu } from '../components/ui/ThemeControls.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useLogout } from '../hooks/useLogout.js';
import { roleLabel } from '../utils/roles.js';
import { accountLinksFor, listEquipmentActionFor, primaryNavFor } from './navigation.js';

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2 rounded text-lg font-semibold tracking-tight text-forest">
      <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded bg-forest text-sm font-bold text-on-primary">E</span>
      EquipShare
    </Link>
  );
}

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('');

function AccountMenu({ onLogout, loggingOut }) {
  const { user } = useAuth();
  return (
    <Menu label={`Account menu for ${user.profile.fullName}`} button={(
      <>
        <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-full bg-forest-tint text-xs font-semibold text-forest">{initials(user.profile.fullName)}</span>
        <span className="hidden max-w-[10rem] truncate xl:inline">{user.profile.fullName}</span>
      </>
    )}>
      <div className="border-b border-line px-3 pb-2 pt-1">
        <p className="truncate text-sm font-medium">{user.profile.fullName}</p>
        <p className="text-xs text-sage">{roleLabel(user.role)} · {user.email}</p>
      </div>
      {accountLinksFor(user).map((item) => (
        <Link key={item.to} to={item.to} role="menuitem" className={menuItemClass}>
          <item.icon aria-hidden="true" size={16} className="text-sage" />{item.label}
        </Link>
      ))}
      <button type="button" role="menuitem" onClick={onLogout} disabled={loggingOut} className={`${menuItemClass} border-t border-line`}>
        <LogOut aria-hidden="true" size={16} className="text-sage" />{loggingOut ? 'Logging out…' : 'Log out'}
      </button>
    </Menu>
  );
}

function DesktopHeader({ onLogout, loggingOut }) {
  const auth = useAuth();
  const { pathname } = useLocation();
  const user = auth.user;
  // The account menu holds Profile on wide screens; guests get Log in / Create account instead.
  const destinations = primaryNavFor(user).filter((item) => item.to !== '/profile' && item.to !== '/login');
  const listAction = listEquipmentActionFor(user);
  return (
    <div className="mx-auto hidden h-16 max-w-7xl items-center gap-6 px-6 lg:flex">
      <Brand />
      <nav aria-label="Main" className="flex items-center gap-1">
        {destinations.map((item) => {
          const active = item.isActive(pathname);
          return (
            <Link key={item.to} to={item.to} aria-current={active ? 'page' : undefined}
              className={`inline-flex h-10 items-center gap-2 rounded px-3 text-sm ${active ? 'bg-forest-tint font-medium text-forest' : 'text-sage hover:bg-surface-raised hover:text-ink'}`}>
              <item.icon aria-hidden="true" size={17} />{item.label}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        {listAction && (
          <Link to={listAction.to} className="inline-flex h-10 items-center gap-2 rounded bg-forest px-4 text-sm font-medium text-on-primary hover:bg-forest-dark">
            <listAction.icon aria-hidden="true" size={17} />{listAction.label}
          </Link>
        )}
        <ThemeMenu />
        {auth.status === 'authenticated' && <AccountMenu onLogout={onLogout} loggingOut={loggingOut} />}
        {auth.status === 'anonymous' && (
          <>
            <NavLink to="/login" className="inline-flex h-10 items-center rounded px-3 text-sm text-ink hover:bg-surface-raised">Log in</NavLink>
            <Link to="/register" className="inline-flex h-10 items-center rounded border border-line bg-surface px-3 text-sm font-medium hover:border-sage">Create account</Link>
          </>
        )}
      </div>
    </div>
  );
}

function MobileTopBar() {
  const auth = useAuth();
  const listAction = listEquipmentActionFor(auth.user);
  return (
    <div className="flex h-14 items-center gap-2 px-4 lg:hidden">
      <Brand />
      <div className="ml-auto flex items-center gap-1">
        {listAction && (
          <Link to={listAction.to} className="inline-flex h-10 items-center gap-1.5 rounded bg-forest px-3 text-sm font-medium text-on-primary hover:bg-forest-dark">
            <listAction.icon aria-hidden="true" size={16} />
            <span>{auth.user ? 'List' : 'List yours'}</span>
          </Link>
        )}
        <ThemeMenu />
      </div>
    </div>
  );
}

function BottomNav() {
  const auth = useAuth();
  const { pathname } = useLocation();
  if (auth.status === 'loading') return null;
  const items = primaryNavFor(auth.user);
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto flex max-w-xl">
        {items.map((item) => {
          const active = item.isActive(pathname);
          return (
            <li key={item.to} className="flex-1">
              <Link to={item.to} aria-current={active ? 'page' : undefined}
                className={`flex h-16 flex-col items-center justify-center gap-1 text-[11px] leading-none ${active ? 'font-semibold text-forest' : 'text-sage'}`}>
                <span className={`grid h-7 w-12 place-items-center rounded-full ${active ? 'bg-forest-tint' : ''}`}>
                  <item.icon aria-hidden="true" size={20} strokeWidth={active ? 2.25 : 1.75} />
                </span>
                <span className="max-w-full truncate px-0.5">{item.shortLabel ?? item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export default function AppLayout() {
  const [logout, logoutState] = useLogout();
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-line bg-paper/95 backdrop-blur supports-[backdrop-filter]:bg-paper/85">
        <DesktopHeader onLogout={logout} loggingOut={logoutState.busy} />
        <MobileTopBar />
      </header>
      {logoutState.error && <p role="alert" className="mx-auto w-full max-w-7xl px-4 pt-3 text-sm text-danger">{logoutState.error}</p>}

      {/* Bottom padding keeps the last content above the mobile bottom bar. */}
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:pb-10 lg:pt-8">
        <Outlet />
      </main>

      <footer className="hidden border-t border-line lg:block">
        <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-2 px-6 py-4 text-xs text-sage">
          <span>EquipShare: equipment sharing and rental management. Academic project.</span>
          <Link to="/status" className="hover:text-ink">System status</Link>
        </div>
      </footer>

      <BottomNav />
    </div>
  );
}
