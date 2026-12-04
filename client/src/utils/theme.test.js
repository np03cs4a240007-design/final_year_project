import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { THEME_STORAGE_KEY, preferenceForSession, readStoredPreference, resolveTheme, storePreference } from './theme.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = String(value); }, data };
}
const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };

describe('theme preference', () => {
  test('light and dark are fixed; system follows the device', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  test('stored preference: only known values, system by default, blocked storage tolerated', () => {
    expect(readStoredPreference(memoryStorage({ [THEME_STORAGE_KEY]: 'dark' }))).toBe('dark');
    expect(readStoredPreference(memoryStorage({ [THEME_STORAGE_KEY]: 'purple' }))).toBe('system');
    expect(readStoredPreference(memoryStorage())).toBe('system');
    expect(readStoredPreference(throwing)).toBe('system');
    const storage = memoryStorage();
    expect(storePreference('light', storage)).toBe(true);
    expect(storage.data[THEME_STORAGE_KEY]).toBe('light');
    expect(storePreference('light', throwing)).toBe(false);
  });

  test('signed in, the account’s saved choice wins; guests keep the local one', () => {
    expect(preferenceForSession({ preferences: { theme: 'dark' } }, 'light')).toBe('dark');
    expect(preferenceForSession(null, 'light')).toBe('light');
    expect(preferenceForSession({ preferences: { theme: 'bogus' } }, 'dark')).toBe('dark');
  });

  test('the no-flash start-up script uses the same storage key', () => {
    const script = readFileSync(new URL('../../public/theme-init.js', import.meta.url), 'utf8');
    expect(script).toContain(`'${THEME_STORAGE_KEY}'`);
  });
});
