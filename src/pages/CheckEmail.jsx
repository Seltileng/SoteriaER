import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, LoaderCircle, MailCheck } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import EmailCodeForm from '../components/EmailCodeForm';
import { useAuth } from '../context/AuthContext';
import { DEMO_MODE } from '../lib/config';
import { EMAIL_OTP_EXPIRY_MINUTES, EMAIL_OTP_LENGTH } from '../lib/auth';

function defaultForRole(role) {
  return role === 'user' ? '/profile' : '/staff';
}

export default function CheckEmail() {
  const {
    isAuthenticated,
    role,
    resendConfirmation,
    confirmPendingDemo,
    verifyEmailCode,
    peekDemoCode,
  } = useAuth();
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

  const [demoCode, setDemoCode] = useState(
    () => location.state?.demoCode || (DEMO_MODE ? peekDemoCode(email) : null),
  );
  const [confirmingDemo, setConfirmingDemo] = useState(false);
  const [error, setError] = useState('');

  if (isAuthenticated && !DEMO_MODE) {
    return <Navigate to={location.state?.from || defaultForRole(role)} replace />;
  }

  const handleVerify = async (code) => {
    const signedIn = await verifyEmailCode(email, code, 'email');
    navigate(location.state?.from || defaultForRole(signedIn?.user?.role || role), {
      replace: true,
    });
  };

  const handleResend = async () => {
    const result = await resendConfirmation(email);
    if (DEMO_MODE) setDemoCode(result?.demoCode || '');
    return result;
  };

  const handleDemoConfirm = async () => {
    setConfirmingDemo(true);
    setError('');
    try {
      await confirmPendingDemo(email);
      navigate(location.state?.from || '/profile', { replace: true });
    } catch (confirmError) {
      setError(confirmError?.message || "We couldn't confirm this sample sign-up.");
      setConfirmingDemo(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Check your email"
      title="Confirm your email address"
      description={
        email
          ? `We sent a ${EMAIL_OTP_LENGTH}-digit code and a confirmation link to ${email}. Enter the code below to finish creating your account.`
          : `We sent a ${EMAIL_OTP_LENGTH}-digit code and a confirmation link. Enter the code below to finish creating your account.`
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
          The code expires in {EMAIL_OTP_EXPIRY_MINUTES} minutes. You can also
          open the confirmation link in your email — either way, you must confirm
          your email before your first login.
        </p>

        {error ? (
          <p className="form-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}

        <EmailCodeForm
          email={email}
          purpose="signup"
          label="Verify and continue"
          demoCode={DEMO_MODE ? demoCode : null}
          onVerify={handleVerify}
          onResend={handleResend}
          onChangeEmail={() => navigate('/signup', { replace: true, state: location.state })}
          hint="Prefer a link? Open the confirmation link in your email instead."
        />

        {DEMO_MODE ? (
          <button
            type="button"
            className="btn btn--outline btn--full"
            onClick={handleDemoConfirm}
            disabled={!email || confirmingDemo}
          >
            {confirmingDemo ? <LoaderCircle className="spin" size={18} aria-hidden="true" /> : null}
            Sample mode only: I clicked the email link — continue
          </button>
        ) : null}
      </div>
    </AuthLayout>
  );
}
