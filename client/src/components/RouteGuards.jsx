// Route guards. These improve the experience only: the API enforces every
// permission itself, so hiding a page here is never the security boundary.
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { roleLabel } from '../utils/roles.js';

function SessionLoading() {
  return (
    <p role="status" className="text-sage">
      Checking your session…
    </p>
  );
}

function SessionError({ error, onRetry }) {
  return (
    <div role="alert" className="max-w-xl">
      <p className="font-medium text-danger">We could not check whether you are signed in.</p>
      <p className="mt-1 text-sm text-sage">{error?.message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 rounded border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-forest-tint"
      >
        Try again
      </button>
    </div>
  );
}

// <Route element={<RequireAuth />}> or <RequireAuth roles={['owner']} />
export function RequireAuth({ roles }) {
  const auth = useAuth();
  const location = useLocation();

  if (auth.status === 'loading') return <SessionLoading />;
  if (auth.status === 'error') return <SessionError error={auth.error} onRetry={auth.retry} />;
  if (auth.status === 'anonymous') return <Navigate to="/login" replace state={{ from: location }} />;

  if (roles && !roles.includes(auth.user.role)) {
    return (
      <section className="max-w-xl">
        <h1 className="text-xl font-semibold">This page is not available for your account</h1>
        <p className="mt-2 text-sage">
          It is for {roles.map(roleLabel).join(' or ').toLowerCase()} accounts. You are signed in as{' '}
          {roleLabel(auth.user.role).toLowerCase()}.
        </p>
        <Link to="/profile" className="mt-4 inline-block text-sm font-medium text-forest underline underline-offset-4">
          Go to your profile
        </Link>
      </section>
    );
  }

  return <Outlet />;
}

// For /login and /register: signed-in users are sent on to where they were going.
export function RedirectIfAuthenticated() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.status === 'loading') return <SessionLoading />;
  if (auth.status === 'authenticated') {
    // Return to the exact page (including its query string and fragment) that sent the visitor
    // here. A scanned handover QR link keeps its code in the fragment, so it survives logging in.
    const from = location.state?.from;
    return <Navigate to={from ? `${from.pathname}${from.search ?? ''}${from.hash ?? ''}` : '/profile'} replace />;
  }
  return <Outlet />;
}
