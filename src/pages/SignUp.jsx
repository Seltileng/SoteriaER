import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, LoaderCircle, Mail, UserRound } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import PasswordField from '../components/PasswordField';
import { useAuth } from '../context/AuthContext';
import { PASSWORD_MIN_LENGTH } from '../lib/auth';
import { DEMO_MODE } from '../lib/config';
import { codeCooldownKey, startCodeCooldown } from '../lib/otp';
import { SUPABASE_CONFIGURED } from '../lib/supabase';

function defaultForRole(role) {
  return role === 'user' ? '/profile' : '/staff';
}

export default function SignUp() {
  const { isAuthenticated, role, signUp } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (isAuthenticated) {
    return <Navigate to={location.state?.from || defaultForRole(role)} replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName) return setError('Enter your full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) return setError('Enter a valid email address.');
    if (password.length < PASSWORD_MIN_LENGTH) {
      return setError(`Password needs at least ${PASSWORD_MIN_LENGTH} characters.`);
    }
    if (password !== confirmPassword) return setError('Passwords do not match.');

    setSubmitting(true);
    setError('');
    try {
      const result = await signUp({ fullName: cleanName, email: cleanEmail, password });
      if (result?.needsConfirmation) {
        try {
          window.sessionStorage.setItem('soteriaer_pending_email', cleanEmail);
        } catch {
          // Query param below still carries it.
        }
        startCodeCooldown(codeCooldownKey('signup', cleanEmail));
        navigate(`/check-email?email=${encodeURIComponent(cleanEmail)}`, {
          replace: true,
          state: {
            email: cleanEmail,
            from: location.state?.from,
            demoCode: result?.demoCode,
          },
        });
      } else {
        // Confirmation disabled in Supabase for this project: already signed in.
        navigate(location.state?.from || '/profile', { replace: true });
      }
    } catch (signUpError) {
      setError(signUpError?.message || 'Sign-up failed. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Create account"
      title="Sign up with your email"
      description="No phone number needed. Confirm your email, then you can sign in."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" state={location.state}>Log in</Link>
        </>
      }
    >
      {!DEMO_MODE && !SUPABASE_CONFIGURED ? (
        <div className="callout callout--danger" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <p>
            Sign-up is not configured yet. Add <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code>.
          </p>
        </div>
      ) : null}

      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="signup-name">Full name</label>
          <div className="input-with-icon">
            <UserRound size={18} aria-hidden="true" />
            <input
              id="signup-name"
              name="fullName"
              type="text"
              autoComplete="name"
              placeholder="Your full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={submitting}
              required
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="signup-email">Email</label>
          <div className="input-with-icon">
            <Mail size={18} aria-hidden="true" />
            <input
              id="signup-email"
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

        <PasswordField
          id="signup-password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
          hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
          disabled={submitting}
        />
        <PasswordField
          id="signup-confirm"
          label="Confirm password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          autoComplete="new-password"
          placeholder="Repeat your password"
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
          {submitting ? 'Creating account…' : 'Create account'}
          {!submitting ? <ArrowRight size={18} aria-hidden="true" /> : null}
        </button>
      </form>
    </AuthLayout>
  );
}
