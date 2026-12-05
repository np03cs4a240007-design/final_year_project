// A workspace with a section sidebar (owner workspace, administration).
// - Wide screens: a sidebar that can be collapsed to icons; the choice is remembered in this
//   browser. A primary action (e.g. "List equipment") stays at the top of the sidebar.
// - Phones and tablets: the sections become a scrollable row of tabs above the content.
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';

const STORAGE_KEY = 'equipshare.sidebar';
function readCollapsed() {
  try { return localStorage.getItem(STORAGE_KEY) === 'collapsed'; } catch { return false; }
}

export default function DashboardLayout({ title, sections, action }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  function toggle() {
    setCollapsed((value) => {
      try { localStorage.setItem(STORAGE_KEY, value ? 'open' : 'collapsed'); } catch { /* not remembered */ }
      return !value;
    });
  }

  return (
    <div className={`lg:grid lg:gap-8 ${collapsed ? 'lg:grid-cols-[3.5rem_1fr]' : 'lg:grid-cols-[14rem_1fr]'}`}>
      {/* Phones and tablets: tabs. */}
      <nav aria-label={title} className="-mx-4 mb-5 border-b border-line px-4 sm:-mx-6 sm:px-6 lg:hidden">
        <ul className="-mb-px flex gap-1 overflow-x-auto">
          {sections.map((section) => (
            <li key={section.to} className="shrink-0">
              <NavLink to={section.to} end={section.end}
                className={({ isActive }) => `flex h-11 items-center gap-2 border-b-2 px-2 text-sm ${isActive ? 'border-forest font-medium text-forest' : 'border-transparent text-sage hover:text-ink'}`}>
                <section.icon aria-hidden="true" size={16} />{section.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {/* Wide screens: sidebar. */}
      <aside aria-label={title} className="hidden lg:block">
        <div className="sticky top-24 space-y-3">
          <div className="flex items-center justify-between gap-2">
            {!collapsed && <p className="px-2 text-xs font-semibold uppercase tracking-wide text-sage">{title}</p>}
            <button type="button" onClick={toggle} aria-expanded={!collapsed}
              aria-label={collapsed ? `Expand ${title} menu` : `Collapse ${title} menu`}
              className="grid h-9 w-9 place-items-center rounded text-sage hover:bg-surface-raised hover:text-ink">
              {collapsed ? <PanelLeftOpen aria-hidden="true" size={18} /> : <PanelLeftClose aria-hidden="true" size={18} />}
            </button>
          </div>
          {action && (
            <Link to={action.to} title={collapsed ? action.label : undefined}
              className={`flex h-10 items-center gap-2 rounded bg-forest text-sm font-medium text-on-primary hover:bg-forest-dark ${collapsed ? 'justify-center' : 'px-3'}`}>
              <action.icon aria-hidden="true" size={17} />
              <span className={collapsed ? 'sr-only' : ''}>{action.label}</span>
            </Link>
          )}
          <ul className="space-y-0.5">
            {sections.map((section) => (
              <li key={section.to}>
                <NavLink to={section.to} end={section.end} title={collapsed ? section.label : undefined}
                  className={({ isActive }) => `flex h-10 items-center gap-3 rounded text-sm ${collapsed ? 'justify-center' : 'px-3'} ${isActive ? 'bg-forest-tint font-medium text-forest' : 'text-sage hover:bg-surface-raised hover:text-ink'}`}>
                  <section.icon aria-hidden="true" size={18} className="shrink-0" />
                  <span className={collapsed ? 'sr-only' : 'truncate'}>{section.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <div className="min-w-0"><Outlet /></div>
    </div>
  );
}
