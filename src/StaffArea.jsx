import { Suspense } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import FullPageLoader from './components/LoadingStates';

/**
 * Staff, admin and login screens live in this lazily-loaded layout route so
 * Supabase Auth never weighs down the public emergency search.
 */
function StaffGate() {
  const { isAuthenticated, initializing } = useAuth();
  const location = useLocation();

  if (initializing) {
    return <FullPageLoader label="Checking your session…" />;
  }

  const isLogin = location.pathname === '/login';

  if (!isAuthenticated && !isLogin) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  return <Outlet />;
}

export default function StaffArea() {
  return (
    <AuthProvider>
      <Suspense fallback={<FullPageLoader label="Loading staff area…" />}>
        <StaffGate />
      </Suspense>
    </AuthProvider>
  );
}
