import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, LoaderCircle, Mail } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import EmailCodeForm from '../components/EmailCodeForm';
import { useAuth } from '../context/AuthContext';
import { DEMO_MODE } from '../lib/config';
import { EMAIL_OTP_EXPIRY_MINUTES, EMAIL_OTP_LENGTH } from '../lib/auth';
import { codeCooldownKey, startCodeCooldown } from '../lib/otp';

export default function ForgotPassword() {
  const { requestPasswordReset, verifyEmailCode } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [codeEmail, setCodeEmail] = useState('');
  const [demoCode, setDemoCode] = useState('');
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
      const result = await requestPasswordReset(cleanEmail);
      startCodeCooldown(codeCooldownKey('recovery', cleanEmail));
      setCodeEmail(cleanEmail);
      setDemoCode(result?.demoCode || '');
      setSent(true);
    } catch {
      setError("We couldn't send the code. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (code) => {
    await verifyEmailCode(codeEmail, code, 'recovery');
    navigate('/reset-password', {
      replace: true,
      state: { email: codeEmail, from: location.state?.from },
    });
  };

  const handleResend = async () => {
    const result = await requestPasswordReset(codeEmail);
    if (DEMO_MODE) setDemoCode(result?.demoCode || '');
    return result;
  };

  return (
    <AuthLayout
      eyebrow="Forgot password"
      title="Reset your password"
      description={
        sent
          ? `Enter the ${EMAIL_OTP_LENGTH}-digit code we sent to ${codeEmail} to set a new password.`
          : "Enter your account email and we'll send you a code (or a reset link) to choose a new password."
      }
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
              If an account exists for that email, a {EMAIL_OTP_LENGTH}-digit code is on
              its way. It expires in {EMAIL_OTP_EXPIRY_MINUTES} minutes.
            </span>
          </p>
          <EmailCodeForm
            email={codeEmail}
            purpose="recovery"
            label="Verify and set new password"
            demoCode={DEMO_MODE ? demoCode : null}
            onVerify={handleVerify}
            onResend={handleResend}
            onChangeEmail={() => {
              setSent(false);
              setEmail(codeEmail);
              setDemoCode('');
              setError('');
            }}
            hint="Prefer a link? Open the reset link in your email instead."
          />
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
            {submitting ? 'Sending…' : 'Send code'}
            {!submitting ? <ArrowRight size={18} aria-hidden="true" /> : null}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
