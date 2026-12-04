// Theme helpers shared by ThemeContext and its tests. public/theme-init.js repeats the same
// rules (it must run before the app loads), so keep the two in step.

export const THEME_STORAGE_KEY = 'equipshare.theme';
export const THEME_PREFERENCES = ['light', 'dark', 'system'];

export function isThemePreference(value) {
  return THEME_PREFERENCES.includes(value);
}

// 'light' | 'dark' for a preference, given whether the device currently prefers dark.
export function resolveTheme(preference, systemPrefersDark) {
  if (preference === 'light' || preference === 'dark') return preference;
  return systemPrefersDark ? 'dark' : 'light';
}

// localStorage can throw (private mode, blocked site data); the theme then simply follows the
// device for this visit.
export function readStoredPreference(storage = globalThis.localStorage) {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY);
    return isThemePreference(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

export function storePreference(preference, storage = globalThis.localStorage) {
  try {
    storage?.setItem(THEME_STORAGE_KEY, preference);
    return true;
  } catch {
    return false;
  }
}

// Which preference wins when the account is known: the account's saved choice (so it is the
// same on every device). Guests keep their local choice.
export function preferenceForSession(user, localPreference) {
  const saved = user?.preferences?.theme;
  return isThemePreference(saved) ? saved : localPreference;
}
