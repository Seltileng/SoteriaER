import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, LoaderCircle, Mail } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import { useAuth } from '../context/AuthContext';
import { DEMO_MODE } from '../lib/config';

export default function ForgotPassword() {
  const { requestPasswordReset } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (DEMO_MODE) {
      try {
        window.sessionStorage.setItem('soteriaer_demo_reset_email', cleanEmail);
      } catch {
        // demoRequestPasswordReset stores the request itself.
      }
    }
    setSubmitting(true);
    setError('');
    try {
      // Same outcome whether or not the email is registered.
      await requestPasswordReset(cleanEmail);
      setSent(true);
    } catch {
      setError("We couldn't send the reset email. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Forgot password"
      title="Reset your password"
      description="Enter your account email and we'll send you a link to choose a new password."
      footer={
        <>
          Remembered it?{' '}
          <Link to="/login" state={location.state}>Back to log in</Link>
        </>
      }
    >
      {sent ? (
        <div className="form-stack">
          <p className="form-success" role="status">
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>
              If an account exists for that email, a password reset link is on its
              way. Check your inbox and spam folder — the link expires soon.
            </span>
          </p>
          {DEMO_MODE ? (
            <Link className="btn btn--primary btn--full btn--large" to="/reset-password">
              Sample mode: continue to reset
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          ) : null}
          <Link className="btn btn--outline btn--full" to="/login" state={location.state}>
            Back to log in
          </Link>
        </div>
      ) : (
        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="forgot-email">Email</label>
            <div className="input-with-icon">
              <Mail size={18} aria-hidden="true" />
              <input
                id="forgot-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck="false"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
                required
              />
            </div>
          </div>

          {error ? (
            <p className="form-error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{error}</span>
            </p>
          ) : null}

          <button type="submit" className="btn btn--primary btn--full btn--large" disabled={submitting}>
            {submitting ? <LoaderCircle className="spin" size={19} aria-hidden="true" /> : null}
            {submitting ? 'Sending…' : 'Send reset link'}
            {!submitting ? <ArrowRight size={18} aria-hidden="true" /> : null}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
