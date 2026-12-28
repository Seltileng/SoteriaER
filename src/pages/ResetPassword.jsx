import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, LoaderCircle } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import PasswordField from '../components/PasswordField';
import { useAuth } from '../context/AuthContext';
import { PASSWORD_MIN_LENGTH } from '../lib/auth';
import { DEMO_MODE } from '../lib/config';
import { consumeAuthRedirect } from '../lib/supabase';

export default function ResetPassword() {
  const { isAuthenticated, isRecovery, initializing, resetPassword, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  // Live mode: the reset link creates a recovery session before landing here.
  if (!initializing && !DEMO_MODE && !isAuthenticated) {
    return (
      <AuthLayout
        eyebrow="Reset password"
        title="This link has expired"
        description="Reset links expire after a short time. Request a new one and we'll email it to you."
      >
        <div className="form-stack">
          <p className="form-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>This reset link is invalid or has already been used.</span>
          </p>
          <Link className="btn btn--primary btn--full btn--large" to="/forgot-password">
            Request a new link
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link className="btn btn--outline btn--full" to="/login">
            Back to log in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  if (done && !DEMO_MODE) {
    return <Navigate to={consumeAuthRedirect('/profile')} replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (password.length < PASSWORD_MIN_LENGTH) {
      return setError(`Password needs at least ${PASSWORD_MIN_LENGTH} characters.`);
    }
    if (password !== confirmPassword) return setError('Passwords do not match.');

    setSubmitting(true);
    setError('');
    try {
      await resetPassword(password);
      setDone(true);
      if (DEMO_MODE) {
        // Sample mode signed the demo user out in demoResetPassword.
        navigate('/login?message=' + encodeURIComponent('Password changed. Log in with your new password.'), {
          replace: true,
        });
      }
      // Live mode keeps the new session; the done branch redirects onward.
    } catch (resetError) {
      setError(resetError?.message || 'Your password could not be changed. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Set new password"
      title="Set new password"
      description={`${location.state?.email ? `For ${location.state.email}. ` : ''}At least ${PASSWORD_MIN_LENGTH} characters. You'll stay signed in on this device.`}
    >
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        <PasswordField
          id="reset-password"
          label="New password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
          disabled={submitting}
        />
        <PasswordField
          id="reset-confirm"
          label="Confirm new password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          autoComplete="new-password"
          placeholder="Repeat your new password"
          disabled={submitting}
        />

        {error ? (
          <p className="form-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}

        <button type="submit" className="btn btn--primary btn--full btn--large" disabled={submitting}>
          {submitting ? <LoaderCircle className="spin" size={19} aria-hidden="true" /> : null}
          {submitting ? 'Saving…' : 'Set new password'}
          {!submitting ? <ArrowRight size={18} aria-hidden="true" /> : null}
        </button>

        {isRecovery && !DEMO_MODE ? (
          <button
            type="button"
            className="btn btn--quiet btn--full"
            onClick={() => signOut().then(() => navigate('/login', { replace: true }))}
          >
            Cancel — sign out instead
          </button>
        ) : null}
      </form>
    </AuthLayout>
  );
}
