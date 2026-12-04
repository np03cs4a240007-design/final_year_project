import { useCallback, useEffect, useState } from 'react';

// Runs `load(signal)` whenever `deps` change and tracks loading / success / error.
// Previous data is kept while reloading so pages don't flash empty.
export function useAsync(load, deps) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((previous) => ({ ...previous, status: 'loading', error: null }));
    load(controller.signal)
      .then((data) => setState({ status: 'success', data, error: null }))
      .catch((error) => {
        if (error.name === 'AbortError') return;
        setState((previous) => ({ status: 'error', data: previous.data, error }));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers pass their own dependency list.
  }, [...deps, version]);

  const reload = useCallback(() => setVersion((n) => n + 1), []);
  const setData = useCallback(
    (updater) => setState((previous) => ({ ...previous, data: typeof updater === 'function' ? updater(previous.data) : updater })),
    [],
  );

  return { ...state, reload, setData };
}
