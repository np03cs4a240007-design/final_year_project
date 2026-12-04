import { useCallback, useEffect, useState } from 'react';
import { getHealth } from '../api/health.js';

// Loads /api/health and exposes { status: 'loading' | 'success' | 'error', data, error, retry }.
// On a 503 the API still returns a body describing the problem, so `data` is kept on error.
export function useHealthCheck() {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((previous) => ({ ...previous, status: 'loading' }));

    getHealth({ signal: controller.signal })
      .then((data) => setState({ status: 'success', data, error: null }))
      .catch((error) => {
        if (error.name === 'AbortError') return;
        setState({ status: 'error', data: error.data ?? null, error });
      });

    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { ...state, retry };
}
