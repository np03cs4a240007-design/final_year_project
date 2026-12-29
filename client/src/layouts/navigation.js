// Role-aware navigation, shared by the desktop header, the mobile bottom bar and the account
// menu, so they always agree. Hiding a link is only a convenience: the API checks every
// permission itself. Never link to a page that is not built.
import {
  Activity, CalendarCheck, CalendarRange, ClipboardList, CreditCard, Flag, Gavel, History,
  LayoutDashboard, LogIn, Map as MapIcon, MessageSquareWarning, Package, Plus, QrCode, ScanLine,
  Search, ShieldCheck, Star, UserRound, Users,
} from 'lucide-react';

const startsWith = (...prefixes) => (path) => prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));

const EXPLORE = { to: '/explore', label: 'Explore', icon: Search, isActive: (path) => path === '/explore' || path.startsWith('/equipment/') };
const MAP = { to: '/map', label: 'Map', icon: MapIcon, isActive: startsWith('/map') };
const PROFILE = { to: '/profile', label: 'Profile', icon: UserRound, isActive: startsWith('/profile', '/reports', '/status') };

// The main destinations: header links on wide screens, bottom bar on phones (at most five).
export function primaryNavFor(user) {
  if (!user) return [EXPLORE, MAP, { to: '/login', label: 'Log in', icon: LogIn, isActive: startsWith('/login', '/register') }];
  switch (user.role) {
    case 'renter':
      return [EXPLORE, MAP, { to: '/rentals', label: 'Bookings', icon: CalendarCheck, isActive: startsWith('/rentals', '/bookings') }, PROFILE];
    case 'owner':
      return [
        EXPLORE, MAP,
        { to: '/owner/bookings', label: 'Bookings', icon: CalendarCheck, isActive: startsWith('/owner/bookings', '/bookings', '/scan') },
        {
          to: '/owner', label: 'My Equipment', shortLabel: 'Equipment', icon: Package,
          isActive: (path) => startsWith('/owner')(path) && !path.startsWith('/owner/bookings'),
        },
        PROFILE,
      ];
    case 'admin':
      return [EXPLORE, MAP, { to: '/admin', label: 'Admin', icon: ShieldCheck, isActive: startsWith('/admin', '/bookings') }, PROFILE];
    default:
      return [EXPLORE, MAP, PROFILE];
  }
}

// "List equipment": owners go straight to the form; visitors are invited to create an owner
// account. Renters and administrators cannot list equipment, so they get no button.
export function listEquipmentActionFor(user) {
  if (!user) return { to: '/register?role=owner', label: 'List equipment', icon: Plus };
  if (user.role === 'owner') return { to: '/owner/listings/new', label: 'List equipment', icon: Plus };
  return null;
}

// Secondary account links (profile menu on desktop, profile page on phones).
export function accountLinksFor(user) {
  if (!user) return [];
  const links = [{ to: '/profile', label: 'Profile and settings', icon: UserRound }];
  if (user.role === 'owner') links.push({ to: '/scan', label: 'Scan a QR code', icon: ScanLine });
  if (user.role === 'renter' || user.role === 'owner') links.push({ to: '/reports', label: 'My reports', icon: Flag });
  if (user.role === 'admin') links.push({ to: '/admin', label: 'Administration', icon: ShieldCheck });
  links.push({ to: '/status', label: 'System status', icon: Activity });
  return links;
}

// The owner workspace sidebar.
export const OWNER_SECTIONS = [
  { to: '/owner', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/owner/listings', label: 'My listings', icon: Package },
  { to: '/owner/bookings', label: 'Bookings and rentals', icon: CalendarCheck },
  { to: '/owner/availability', label: 'Availability', icon: CalendarRange },
  { to: '/owner/payments', label: 'Payments and deposits', icon: CreditCard },
  { to: '/scan', label: 'Scan QR code', icon: QrCode },
];

// The administration sidebar.
export const ADMIN_SECTIONS = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/listings', label: 'Listings', icon: Package },
  { to: '/admin/bookings', label: 'Bookings', icon: ClipboardList },
  { to: '/admin/payments', label: 'Payments & Deposits', icon: CreditCard },
  { to: '/admin/disputes', label: 'Disputes and refunds', icon: Gavel },
  { to: '/admin/reports', label: 'Reports', icon: MessageSquareWarning },
  { to: '/admin/reviews', label: 'Reviews', icon: Star },
  { to: '/admin/audit', label: 'Audit History', icon: History },
];

