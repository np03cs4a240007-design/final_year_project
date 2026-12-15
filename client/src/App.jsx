// Auth-only routing so the login and register pages can run on their own:
// "/" goes to the login page, a successful login/register lands on /profile,
// and /status proves the browser can reach the API and database.
import { LogOut } from 'lucide-react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import FormMessage from './components/FormMessage.jsx';
import { RedirectIfAuthenticated, RequireAuth } from './components/RouteGuards.jsx';
import { useAuth } from './hooks/useAuth.js';
import { useLogout } from './hooks/useLogout.js';
import AuthLayout from './layouts/AuthLayout.jsx';
import ForgotPasswordPage from './pages/ForgotPasswordPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import SystemStatusPage from './pages/SystemStatusPage.jsx';
import { roleLabel } from './utils/roles.js';

// Shown after login/registration (RedirectIfAuthenticated sends signed-in users here).
function SignedInPage() {
  const { user } = useAuth();
  const [logout, { busy, error }] = useLogout();
  const fullName = user?.profile?.fullName ?? user?.fullName ?? '';

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl items-center px-4 py-10">
      <section className="w-full rounded-dialog border border-line bg-surface p-6 shadow-overlay sm:p-8">
        <h1 className="text-display-sm font-semibold text-ink">
          {fullName ? `Welcome, ${fullName}` : 'You are signed in'}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-sage">
          You are signed in to EquipShare. Registration and login are working.
        </p>

        <dl className="mt-6 space-y-3 text-sm">
          {fullName && (
            <div className="flex gap-3">
              <dt className="w-32 shrink-0 text-sage">Name</dt>
              <dd className="text-ink">{fullName}</dd>
            </div>
          )}
          {user?.email && (
            <div className="flex gap-3">
              <dt className="w-32 shrink-0 text-sage">Email</dt>
              <dd className="text-ink">{user.email}</dd>
            </div>
          )}
          {user?.role && (
            <div className="flex gap-3">
              <dt className="w-32 shrink-0 text-sage">Account type</dt>
              <dd className="text-ink">{roleLabel(user.role)}</dd>
            </div>
          )}
        </dl>

        <div className="mt-6">
          <FormMessage tone="error">{error}</FormMessage>
        </div>

        <button
          type="button"
          onClick={logout}
          disabled={busy}
          className="mt-6 inline-flex items-center gap-2 rounded border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-forest-tint disabled:opacity-60"
        >
          <LogOut aria-hidden="true" size={16} />
          {busy ? 'Logging out…' : 'Log out'}
        </button>

        <p className="mt-4 text-sm">
          <Link to="/status" className="font-medium text-forest underline-offset-4 hover:underline">
            Check system status
          </Link>
        </p>
      </section>
    </main>
  );
}

function StatusPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <p className="mb-4 text-sm">
        <Link to="/" className="font-medium text-forest underline-offset-4 hover:underline">
          Back
        </Link>
      </p>
      <SystemStatusPage />
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route index element={<Navigate to="/login" replace />} />

      {/* Sign-in, registration and password help: a focused layout without app navigation. */}
      <Route element={<AuthLayout />}>
        <Route element={<RedirectIfAuthenticated />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
        </Route>
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
      </Route>

      {/* Landing page after a successful login or registration. */}
      <Route element={<RequireAuth />}>
        <Route path="profile" element={<SignedInPage />} />
      </Route>

      <Route path="status" element={<StatusPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
