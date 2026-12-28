import { Suspense } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import FullPageLoader from './components/LoadingStates';
import AppHeader from './components/AppHeader';
import { rememberAuthRedirect } from './lib/supabase';

const PUBLIC_AUTH_PATHS = [
  '/login',
  '/signup',
  '/check-email',
  '/forgot-password',
  '/reset-password',
  '/auth/callback',
];

/** Required roles per protected path. /profile: any signed-in user. */
function requiredRoles(pathname) {
  if (pathname === '/admin') return ['admin'];
  if (pathname === '/staff') return ['staff', 'admin'];
  return null; // any authenticated role (including "user")
}

function Forbidden({ allowed }) {
  return (
    <div className="app-page">
      <AppHeader />
      <main className="container app-main">
        <div className="state-panel state-panel--error" role="alert">
          <span className="state-panel__icon" aria-hidden="true">
            <ShieldAlert size={28} />
          </span>
          <h1>You don&apos;t have access to this page</h1>
          <p>
            This area is for {allowed === 'admin' ? 'administrators' : 'hospital staff'}.
            New accounts start as &ldquo;user&rdquo; — ask an administrator if you need
            a different role.
          </p>
          <div className="state-panel__actions">
            <Link className="btn btn--primary" to="/profile">Go to your profile</Link>
            <Link className="btn btn--outline" to="/">Public search</Link>
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * Auth pages + protected pages live in this lazily-loaded layout route so
 * Supabase Auth never weighs down the public emergency search.
 */
function StaffGate() {
  const { isAuthenticated, initializing, role } = useAuth();
  const location = useLocation();
  const pathname = location.pathname;

  if (initializing) {
    return <FullPageLoader label="Checking your session…" />;
  }

  const isPublicAuth = PUBLIC_AUTH_PATHS.includes(pathname);

  if (!isAuthenticated && !isPublicAuth) {
    const from = `${pathname}${location.search}`;
    rememberAuthRedirect(from);
    return <Navigate to="/login" replace state={{ from }} />;
  }

  if (!isAuthenticated) return <Outlet />;

  // Signed in.
  const required = requiredRoles(pathname);
  if (required && !required.includes(role)) {
    return <Forbidden allowed={required[0]} />;
  }

  return <Outlet />;
}

export default function StaffArea() {
  return (
    <AuthProvider>
      <Suspense fallback={<FullPageLoader label="Loading…" />}>
        <StaffGate />
      </Suspense>
    </AuthProvider>
  );
}
