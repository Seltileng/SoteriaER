import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, LoaderCircle, Mail } from 'lucide-react';
import { EMAIL_OTP_EXPIRY_MINUTES, EMAIL_OTP_LENGTH, RESEND_COOLDOWN_SECONDS } from '../lib/auth';
import { codeCooldownKey, readCodeCooldown, startCodeCooldown } from '../lib/otp';

/**
 * Single-input email code screen shared by code login, sign-up confirmation
 * and password recovery. One numeric input supports paste and SMS/email autofill.
 */
export default function EmailCodeForm({
  email,
  purpose,
  onVerify,
  onResend,
  onChangeEmail,
  demoCode,
  hint,
  label = 'Verify',
}) {
  const storageKey = codeCooldownKey(purpose, email);
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(() => readCodeCooldown(storageKey));
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const coolingDown = cooldown > 0;
  useEffect(() => {
    if (!coolingDown) return undefined;
    const timer = window.setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [coolingDown]);

  useEffect(() => {
    setCooldown(readCodeCooldown(codeCooldownKey(purpose, email)));
    setCode('');
    setError('');
    setNotice('');
  }, [purpose, email]);

  const busy = verifying || resending;

  const handleVerify = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (code.length !== EMAIL_OTP_LENGTH) {
      setError(`Enter the ${EMAIL_OTP_LENGTH}-digit code from your email.`);
      return;
    }
    setVerifying(true);
    setError('');
    setNotice('');
    try {
      await onVerify(code);
      // On success the parent navigates away; keep the spinner until then.
    } catch (verifyError) {
      setError(verifyError?.message || 'That code is incorrect or has expired. Request a new one.');
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (busy || cooldown > 0) return;
    setResending(true);
    setError('');
    setNotice('');
    try {
      await onResend();
      setCooldown(startCodeCooldown(storageKey, RESEND_COOLDOWN_SECONDS));
      setNotice(`A new code was sent to ${email}. It expires in ${EMAIL_OTP_EXPIRY_MINUTES} minutes.`);
    } catch (resendError) {
      setError(resendError?.message || "We couldn't send the code. Please try again.");
    } finally {
      setResending(false);
    }
  };

  return (
    <form className="form-stack code-form" onSubmit={handleVerify} noValidate>
      <p className="code-form__email">
        <Mail size={17} aria-hidden="true" />
        <span>
          Enter the {EMAIL_OTP_LENGTH}-digit code sent to <strong>{email}</strong>
        </span>
      </p>

      {demoCode ? (
        <p className="demo-code" role="status">
          Sample mode — no email is sent. Your code is <code>{demoCode}</code>
        </p>
      ) : null}

      <div className="field">
        <label htmlFor="email-code">Verification code</label>
        <input
          id="email-code"
          name="code"
          className="code-input"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          autoCapitalize="off"
          spellCheck="false"
          maxLength={EMAIL_OTP_LENGTH}
          placeholder={'0'.repeat(EMAIL_OTP_LENGTH)}
          value={code}
          onChange={(event) => {
            setCode(event.target.value.replace(/\D/g, '').slice(0, EMAIL_OTP_LENGTH));
            if (error) setError('');
          }}
          disabled={busy}
          aria-invalid={Boolean(error)}
          autoFocus
          required
        />
        <p className="field-hint">
          Paste or autofill the code. It expires in {EMAIL_OTP_EXPIRY_MINUTES} minutes.
        </p>
      </div>

      {hint ? <p className="code-form__hint">{hint}</p> : null}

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
        type="submit"
        className="btn btn--primary btn--full btn--large"
        disabled={busy || code.length !== EMAIL_OTP_LENGTH}
      >
        {verifying ? <LoaderCircle className="spin" size={19} aria-hidden="true" /> : null}
        {verifying ? 'Verifying…' : label}
        {!verifying ? <ArrowRight size={18} aria-hidden="true" /> : null}
      </button>

      <div className="code-form__actions">
        <button type="button" className="link-button" onClick={onChangeEmail} disabled={busy}>
          Change email
        </button>
        <button
          type="button"
          className="link-button"
          onClick={handleResend}
          disabled={busy || cooldown > 0}
        >
          {resending
            ? 'Sending…'
            : cooldown > 0
              ? `Resend code in ${cooldown}s`
              : 'Resend code'}
        </button>
      </div>
    </form>
  );
}
