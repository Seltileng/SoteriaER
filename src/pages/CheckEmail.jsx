import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, LoaderCircle, MailCheck } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import { useAuth } from '../context/AuthContext';
import { DEMO_MODE } from '../lib/config';

const RESEND_COOLDOWN_SECONDS = 60;
const COOLDOWN_KEY = 'soteriaer_resend_cooldown_until';

function readCooldown() {
  try {
    const until = Number(window.sessionStorage.getItem(COOLDOWN_KEY) || 0);
    return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
  } catch {
    return 0;
  }
}

export default function CheckEmail() {
  const { isAuthenticated, role, resendConfirmation, confirmPendingDemo } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const email =
    location.state?.email ||
    searchParams.get('email') ||
    (() => {
      try {
        return window.sessionStorage.getItem('soteriaer_pending_email') || '';
      } catch {
        return '';
      }
    })();

  const [cooldown, setCooldown] = useState(readCooldown);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const coolingDown = cooldown > 0;
  useEffect(() => {
    if (!coolingDown) return undefined;
    const timer = window.setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [coolingDown]);

  if (isAuthenticated && !DEMO_MODE) {
    return <Navigate to={location.state?.from || (role === 'user' ? '/profile' : '/staff')} replace />;
  }

  const startCooldown = () => {
    setCooldown(RESEND_COOLDOWN_SECONDS);
    try {
      window.sessionStorage.setItem(COOLDOWN_KEY, String(Date.now() + RESEND_COOLDOWN_SECONDS * 1000));
    } catch {
      // The ticking state still enforces this visit's cooldown.
    }
  };

  const handleResend = async () => {
    if (!email || sending || cooldown > 0) return;
    setSending(true);
    setError('');
    setNotice('');
    try {
      await resendConfirmation(email);
      setNotice('Confirmation email sent again. Check your inbox (and spam folder).');
      startCooldown();
    } catch (resendError) {
      setError(resendError?.message || "We couldn't resend the email. Please try again.");
    } finally {
      setSending(false);
    }
  };

  const handleDemoConfirm = async () => {
    setSending(true);
    setError('');
    try {
      await confirmPendingDemo(email);
      navigate(location.state?.from || '/profile', { replace: true });
    } catch (confirmError) {
      setError(confirmError?.message || "We couldn't confirm this sample sign-up.");
      setSending(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Check your email"
      title="Confirm your email address"
      description={
        email
          ? `We sent a confirmation link to ${email}. Open it to finish creating your account, then you'll be signed in.`
          : 'We sent you a confirmation link. Open it to finish creating your account, then you\'ll be signed in.'
      }
      footer={
        <>
          Wrong email?{' '}
          <Link to="/signup" state={location.state}>Sign up again</Link>
          {' · '}
          <Link to="/login" state={location.state}>Back to log in</Link>
        </>
      }
    >
      <div className="form-stack">
        <span className="state-panel__icon" aria-hidden="true">
          <MailCheck size={28} />
        </span>

        <p>
          The link expires for security reasons. If it has expired, resend a fresh
          one below — you must confirm your email before your first login.
        </p>

        {notice ? (
          <p className="form-success" role="status">
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>{notice}</span>
          </p>
        ) : null}
        {error ? (
          <p className="form-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}

        <button
          type="button"
          className="btn btn--primary btn--full btn--large"
          onClick={handleResend}
          disabled={!email || sending || cooldown > 0}
        >
          {sending ? <LoaderCircle className="spin" size={19} aria-hidden="true" /> : null}
          {cooldown > 0 ? `Resend email in ${cooldown}s` : 'Resend confirmation email'}
        </button>

        {DEMO_MODE ? (
          <button type="button" className="btn btn--outline btn--full" onClick={handleDemoConfirm} disabled={!email || sending}>
            Sample mode only: I clicked the email link — continue
          </button>
        ) : null}
      </div>
    </AuthLayout>
  );
}
