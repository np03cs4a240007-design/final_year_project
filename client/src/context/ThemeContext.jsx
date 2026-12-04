// The interface theme: 'light', 'dark' or 'system' (follow the device).
// - Guests: the choice is kept in this browser (localStorage).
// - Signed in: the choice is saved to the account, and the account's saved choice is applied
//   after login on any device. It is also kept locally so the next visit starts with it
//   before the session has loaded (public/theme-init.js applies it before the first paint).
import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { updateMyPreferences } from '../api/users.js';
import { useAuth } from '../hooks/useAuth.js';
import { preferenceForSession, readStoredPreference, resolveTheme, storePreference } from '../utils/theme.js';

export const ThemeContext = createContext(null);

const darkQuery = () => window.matchMedia?.('(prefers-color-scheme: dark)');

export function ThemeProvider({ children }) {
  const auth = useAuth();
  const [preference, setPreference] = useState(() => readStoredPreference());
  const [systemDark, setSystemDark] = useState(() => Boolean(darkQuery()?.matches));
  const [saveState, setSaveState] = useState({ status: 'idle', error: null });

  // Follow the device while "system" is chosen (and keep the value current for later).
  useEffect(() => {
    const query = darkQuery();
    if (!query) return undefined;
    const onChange = (event) => setSystemDark(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // After login (or when the session loads), the account's saved choice wins.
  const accountTheme = auth.user?.preferences?.theme;
  useEffect(() => {
    if (!accountTheme) return;
    setPreference((current) => {
      const next = preferenceForSession(auth.user, current);
      storePreference(next);
      return next;
    });
  }, [accountTheme]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the account's value changes

  const resolved = resolveTheme(preference, systemDark);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolved);
  }, [resolved]);

  const signedIn = auth.status === 'authenticated';
  const { setUser } = auth;
  const choose = useCallback(async (next) => {
    setPreference(next);
    storePreference(next);
    if (!signedIn) return;
    setSaveState({ status: 'saving', error: null });
    try {
      setUser(await updateMyPreferences({ theme: next }));
      setSaveState({ status: 'saved', error: null });
    } catch (error) {
      // The theme still applies on this device; the account keeps its previous choice.
      setSaveState({ status: 'error', error });
    }
  }, [signedIn, setUser]);

  const value = useMemo(() => ({ preference, resolved, choose, saveState, signedIn }), [preference, resolved, choose, saveState, signedIn]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
