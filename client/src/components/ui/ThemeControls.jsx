// Theme choice: a compact menu for the header, and a full radio group for the settings page.
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme.js';
import Menu, { menuItemClass } from './Menu.jsx';

export const THEME_OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun, hint: 'Always use the light theme.' },
  { value: 'dark', label: 'Dark', icon: Moon, hint: 'Always use the dark theme.' },
  { value: 'system', label: 'System', icon: Monitor, hint: 'Follow your device’s setting.' },
];

export function ThemeMenu() {
  const { preference, resolved, choose } = useTheme();
  const Icon = preference === 'system' ? Monitor : resolved === 'dark' ? Moon : Sun;
  return (
    <Menu label={`Theme: ${THEME_OPTIONS.find((o) => o.value === preference).label}`} button={<Icon aria-hidden="true" size={18} />}>
      {THEME_OPTIONS.map((option) => (
        <button key={option.value} type="button" role="menuitemradio" aria-checked={preference === option.value}
          onClick={() => choose(option.value)} className={`${menuItemClass} ${preference === option.value ? 'font-medium text-forest' : ''}`}>
          <option.icon aria-hidden="true" size={16} />
          {option.label}
          {preference === option.value && <span className="ml-auto text-xs text-sage">Selected</span>}
        </button>
      ))}
    </Menu>
  );
}

export function ThemeSettings() {
  const { preference, choose, saveState, signedIn } = useTheme();
  return (
    <fieldset>
      <legend className="font-semibold">Appearance</legend>
      <p className="mt-1 text-sm text-sage">
        {signedIn ? 'Saved to your account, so it applies on every device you sign in on.' : 'Saved in this browser.'}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {THEME_OPTIONS.map((option) => (
          <label key={option.value}
            className={`flex cursor-pointer items-start gap-3 rounded border p-3 text-sm ${preference === option.value ? 'border-forest bg-forest-tint' : 'border-line bg-surface hover:border-sage'}`}>
            <input type="radio" name="theme" value={option.value} checked={preference === option.value}
              onChange={() => choose(option.value)} className="mt-0.5 accent-forest" />
            <span>
              <span className="flex items-center gap-2 font-medium"><option.icon aria-hidden="true" size={16} />{option.label}</span>
              <span className="text-sage">{option.hint}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="mt-2 min-h-5 text-sm" aria-live="polite">
        {saveState.status === 'saving' && <span className="text-sage">Saving…</span>}
        {saveState.status === 'saved' && <span className="text-forest">Saved to your account.</span>}
        {saveState.status === 'error' && (
          <span className="text-danger">Applied on this device, but not saved to your account: {saveState.error.message}</span>
        )}
      </p>
    </fieldset>
  );
}
