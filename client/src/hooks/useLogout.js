import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './useAuth.js';

// [logout, { busy, error }]. If the server cannot end the session the user stays signed in
// and the error says so.
export function useLogout() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState({ busy: false, error: null });
  async function logout() {
    setState({ busy: true, error: null });
    try {
      await auth.logout();
      navigate('/login', { replace: true });
      setState({ busy: false, error: null });
    } catch (error) {
      setState({ busy: false, error: `Could not log out: ${error.message}` });
    }
  }
  return [logout, state];
}
