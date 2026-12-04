// Holds who is signed in. On page load it asks the API (/auth/me), because the
// session cookie is HttpOnly and cannot be read by JavaScript.
//
// status: 'loading' | 'authenticated' | 'anonymous' | 'error' (API unreachable)
import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import * as authApi from '../api/auth.js';
import { setUnauthorizedHandler } from '../api/client.js';

export const AuthContext = createContext(null);

const ANONYMOUS = { status: 'anonymous', user: null, error: null };

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null, error: null });

  const loadCurrentUser = useCallback(async (signal) => {
    try {
      const user = await authApi.getCurrentUser({ signal });
      setState(user ? { status: 'authenticated', user, error: null } : ANONYMOUS);
    } catch (error) {
      if (error.name === 'AbortError') return;
      setState({ status: 'error', user: null, error });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadCurrentUser(controller.signal);
    return () => controller.abort();
  }, [loadCurrentUser]);

  // If the server says the session ended (expired, revoked elsewhere), reflect it here.
  useEffect(() => {
    setUnauthorizedHandler(() => setState(ANONYMOUS));
    return () => setUnauthorizedHandler(null);
  }, []);

  const value = useMemo(() => ({
    ...state,
    async login(credentials) {
      const user = await authApi.login(credentials);
      setState({ status: 'authenticated', user, error: null });
      return user;
    },
    async register(details) {
      const user = await authApi.register(details);
      setState({ status: 'authenticated', user, error: null });
      return user;
    },
    async logout() {
      await authApi.logout();
      setState(ANONYMOUS);
    },
    // Replace the stored user after a profile update.
    setUser(user) {
      setState((previous) => ({ ...previous, user }));
    },
    retry() {
      setState({ status: 'loading', user: null, error: null });
      loadCurrentUser();
    },
  }), [state, loadCurrentUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
