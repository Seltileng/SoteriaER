import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, MailCheck } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import EmailCodeForm from '../components/EmailCodeForm';
import { useAuth } from '../context/AuthContext';
import { EMAIL_OTP_EXPIRY_MINUTES, EMAIL_OTP_LENGTH } from '../lib/auth';
import { dashboardPathFor } from '../lib/roles';

function defaultForRole(role) {
  return dashboardPathFor(role);
}

export default function CheckEmail() {
  const {
    isAuthenticated,
    role,
    resendConfirmation,
    verifyEmailCode,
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

  if (isAuthenticated) {
    return <Navigate to={location.state?.from || defaultForRole(role)} replace />;
  }

  const handleVerify = async (code) => {
    const signedIn = await verifyEmailCode(email, code, 'email');
    navigate(location.state?.from || defaultForRole(signedIn?.user?.role || role), {
      replace: true,
    });
  };

  const handleResend = async () => {
    await resendConfirmation(email);
    return true;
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

        <EmailCodeForm
          email={email}
          purpose="signup"
          label="Verify and continue"
          onVerify={handleVerify}
          onResend={handleResend}
          onChangeEmail={() => navigate('/signup', { replace: true, state: location.state })}
          hint="Prefer a link? Open the confirmation link in your email instead."
        />
      </div>
    </AuthLayout>
  );
}
