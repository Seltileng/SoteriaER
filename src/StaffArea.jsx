import { Suspense } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import FullPageLoader from './components/LoadingStates';
import AppHeader from './components/AppHeader';
import { rememberAuthRedirect } from './lib/supabase';
import { isRoleAllowed } from './lib/roles';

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
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return ['admin'];
  if (pathname === '/staff' || pathname.startsWith('/staff/')) return ['staff', 'hospital', 'admin'];
  if (pathname === '/hospital' || pathname.startsWith('/hospital/')) return ['hospital', 'staff'];
  if (pathname === '/doctor' || pathname.startsWith('/doctor/')) return ['doctor'];
  if (pathname === '/patient' || pathname.startsWith('/patient/')) return ['user', 'patient'];
  return null; // any authenticated role (including "user")
}

function requiredAreaLabel(allowed) {
  if (allowed.includes('admin')) return 'platform administrators';
  if (allowed.includes('doctor')) return 'verified doctors';
  if (allowed.includes('hospital')) return 'hospital accounts';
  if (allowed.includes('staff')) return 'hospital staff';
  return 'patients';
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
            This area is for {requiredAreaLabel(allowed)}. Sign in with the account
            that has access, or return to your own dashboard.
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
  if (required && !isRoleAllowed(role, required)) {
    return <Forbidden allowed={required} />;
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
