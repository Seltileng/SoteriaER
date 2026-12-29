import { useEffect, useRef } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import FullPageLoader from '../components/LoadingStates';
import { useAuth } from '../context/AuthContext';
import { consumeAuthRedirect, peekAuthRedirect, safeInternalRedirect } from '../lib/supabase';
import { dashboardPathFor } from '../lib/roles';

/**
 * Landing page for Supabase email links (confirmation + password reset).
 * Supabase JS exchanges the tokens in the URL for a session automatically
 * (detectSessionInUrl); this page then sends the user onward.
 */
export default function AuthCallback() {
  const { isAuthenticated, isRecovery, initializing, role } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const handledRef = useRef(false);

  const nextParam = safeInternalRedirect(searchParams.get('next'), null);
  // Supabase sometimes reports errors in the hash/query (expired link etc.).
  const hashError = typeof window !== 'undefined'
    ? new URLSearchParams(window.location.hash.replace(/^#/, '')).get('error_description')
    : null;

  const fallbackForRole = dashboardPathFor(role);

  useEffect(() => {
    if (initializing || handledRef.current) return;
    if (isRecovery && isAuthenticated) {
      handledRef.current = true;
      navigate('/reset-password', { replace: true });
      return;
    }
    if (isAuthenticated) {
      handledRef.current = true;
      const target = nextParam || consumeAuthRedirect(fallbackForRole);
      navigate(target, { replace: true });
    }
  }, [initializing, isAuthenticated, isRecovery, navigate, nextParam, fallbackForRole]);

  if (initializing) {
    return <FullPageLoader label="Confirming your email…" />;
  }

  if (isAuthenticated) {
    // Effect above is navigating; keep the loader until it fires.
    return <FullPageLoader label="Taking you back…" />;
  }

  return (
    <AuthLayout
      eyebrow="Email link"
      title="That link didn't sign you in"
      description="The confirmation or reset link may have expired, or it was already used."
    >
      <div className="form-stack">
        {hashError ? (
          <p className="form-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>This link has expired or is invalid. Request a new one below.</span>
          </p>
        ) : (
          <p className="form-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>We couldn&apos;t confirm that link. It may have expired.</span>
          </p>
        )}
        <Link className="btn btn--primary btn--full btn--large" to="/forgot-password">
          Request a new reset link
        </Link>
        <Link className="btn btn--outline btn--full" to="/login" state={peekAuthRedirect() ? { from: peekAuthRedirect() } : undefined}>
          Back to log in
        </Link>
      </div>
    </AuthLayout>
  );
}
