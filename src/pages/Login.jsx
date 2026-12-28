import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BellRing,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  LoaderCircle,
  Lock,
  Mail,
  Radio,
  UserRound,
} from 'lucide-react';
import Logo from '../components/Logo';
import Call112 from '../components/Call112';
import EmailCodeForm from '../components/EmailCodeForm';
import { useAuth } from '../context/AuthContext';
import { DEMO_MODE } from '../lib/config';
import { codeCooldownKey, startCodeCooldown } from '../lib/otp';
import { EMAIL_OTP_EXPIRY_MINUTES, EMAIL_OTP_LENGTH } from '../lib/auth';
import {
  SUPABASE_CONFIGURED,
  peekAuthRedirect,
  safeInternalRedirect,
} from '../lib/supabase';

function defaultForRole(role) {
  return role === 'user' ? '/profile' : '/staff';
}

export default function Login() {
  const { isAuthenticated, role, signIn, sendEmailCode, verifyEmailCode, demoAccounts } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [tab, setTab] = useState('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [codeStep, setCodeStep] = useState('email');
  const [codeEmail, setCodeEmail] = useState('');
  const [codeSending, setCodeSending] = useState(false);
  const [codeNotice, setCodeNotice] = useState('');
  const [demoCode, setDemoCode] = useState('');

  const pageMessage = new URLSearchParams(location.search).get('message') || '';

  // "Return to where they were": route state first, then the value stored
  // before an auth round-trip, then a sensible home for the account's role.
  const redirectTo =
    safeInternalRedirect(location.state?.from, null) ||
    peekAuthRedirect() ||
    defaultForRole(role);

  const targetFor = (signedInRole) =>
    safeInternalRedirect(location.state?.from, null) ||
    peekAuthRedirect() ||
    defaultForRole(signedInRole || role);

  if (isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  const switchTab = (nextTab) => {
    setTab(nextTab);
    setError('');
    setCodeNotice('');
  };

  const fillSampleAccount = (account) => {
    setEmail(account.email);
    setPassword(account.password);
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Enter your email address and password.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const signedIn = await signIn(cleanEmail, password);
      navigate(targetFor(signedIn?.user?.role), { replace: true });
    } catch (signInError) {
      setError(
        signInError?.message || 'Sign in failed. Check your details and try again.',
      );
      setSubmitting(false);
    }
  };

  const handleSendCode = async (event) => {
    event.preventDefault();
    if (codeSending) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    setCodeSending(true);
    setError('');
    setCodeNotice('');
    try {
      const result = await sendEmailCode(cleanEmail);
      startCodeCooldown(codeCooldownKey('login', cleanEmail));
      setCodeEmail(cleanEmail);
      setDemoCode(result?.demoCode || '');
      setCodeNotice(
        `If an account exists for ${cleanEmail}, we sent a ${EMAIL_OTP_LENGTH}-digit code. It expires in ${EMAIL_OTP_EXPIRY_MINUTES} minutes.`,
      );
      setCodeStep('verify');
    } catch {
      setError("We couldn't send the code. Check your connection and try again.");
    } finally {
      setCodeSending(false);
    }
  };

  const handleVerifyCode = async (code) => {
    const signedIn = await verifyEmailCode(codeEmail, code, 'email');
    navigate(targetFor(signedIn?.user?.role), { replace: true });
  };

  return (
    <div className="login-page">
      <div className="login-shell">
        <aside className="login-story">
          <div className="login-story__rings" aria-hidden="true" />
          <div className="login-story__inner">
            <Logo />
            <div className="login-story__copy">
              <p className="login-story__eyebrow">For hospital staff</p>
              <h1>The next few minutes matter. Keep the status right.</h1>
              <p className="login-story__lead">
                Update emergency intake and capacity in seconds. See alerts from
                people who may be on the way to your hospital.
              </p>
              <ul className="login-story__list">
                <li>
                  <span aria-hidden="true">
                    <Radio size={18} />
                  </span>
                  <div>
                    <strong>One-tap status toggles</strong>
                    <p>Accepting emergencies, beds, oxygen and blood.</p>
                  </div>
                </li>
                <li>
                  <span aria-hidden="true">
                    <BellRing size={18} />
                  </span>
                  <div>
                    <strong>Incoming crash alerts</strong>
                    <p>See what families and bystanders have reported.</p>
                  </div>
                </li>
                <li>
                  <span aria-hidden="true">
                    <CheckCircle2 size={18} />
                  </span>
                  <div>
                    <strong>&ldquo;Confirm still correct&rdquo;</strong>
                    <p>Re-confirm your status so it doesn&apos;t turn Unconfirmed.</p>
                  </div>
                </li>
              </ul>
            </div>
            <div className="login-story__note">
              <Info size={17} aria-hidden="true" />
              <p>
                An alert is a heads-up, not a bed reservation. Patients are still
                asked to call ahead or call 112.
              </p>
            </div>
          </div>
        </aside>

        <main className="login-main">
          <div className="login-main__inner">
            <Link to="/" className="login-back">
              <ArrowLeft size={16} aria-hidden="true" />
              Back to public search
            </Link>

            <div className="login-card">
              <div className="login-card__head">
                <p className="eyebrow">Log in</p>
                <h2>Log in to SoteriaER</h2>
                <p>
                  Use your password or a one-time email code. New here? Create an
                  account below and confirm your email to activate it.
                </p>
              </div>

              <div className="auth-tabs" role="tablist" aria-label="Sign-in method">
                <button
                  type="button"
                  role="tab"
                  id="tab-password"
                  aria-controls="panel-password"
                  aria-selected={tab === 'password'}
                  className={`auth-tabs__tab${tab === 'password' ? ' is-active' : ''}`}
                  onClick={() => switchTab('password')}
                >
                  <Lock size={16} aria-hidden="true" />
                  Password
                </button>
                <button
                  type="button"
                  role="tab"
                  id="tab-code"
                  aria-controls="panel-code"
                  aria-selected={tab === 'code'}
                  className={`auth-tabs__tab${tab === 'code' ? ' is-active' : ''}`}
                  onClick={() => switchTab('code')}
                >
                  <Mail size={16} aria-hidden="true" />
                  Email code
                </button>
              </div>

              {pageMessage ? (
                <p className="form-success" role="status">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>{pageMessage}</span>
                </p>
              ) : null}

              {!DEMO_MODE && !SUPABASE_CONFIGURED ? (
                <div className="callout callout--danger" role="alert">
                  <AlertTriangle size={18} aria-hidden="true" />
                  <p>
                    Staff login is not configured. Add{' '}
                    <code>VITE_SUPABASE_URL</code> and{' '}
                    <code>VITE_SUPABASE_ANON_KEY</code> to enable it.
                  </p>
                </div>
              ) : null}

              {tab === 'password' ? (
                <div role="tabpanel" id="panel-password" aria-labelledby="tab-password">
                  <form className="form-stack" onSubmit={handleSubmit} noValidate>
                    <div className="field">
                      <label htmlFor="login-email">Work email</label>
                      <div className="input-with-icon">
                        <UserRound size={18} aria-hidden="true" />
                        <input
                          id="login-email"
                          name="email"
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          autoCapitalize="none"
                          spellCheck="false"
                          placeholder="you@hospital.org"
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          disabled={submitting}
                          required
                        />
                      </div>
                    </div>

                    <div className="field">
                      <label htmlFor="login-password">Password</label>
                      <div className="input-with-icon input-with-icon--password">
                        <Lock size={18} aria-hidden="true" />
                        <input
                          id="login-password"
                          name="password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          placeholder="Enter your password"
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          disabled={submitting}
                          required
                        />
                        <button
                          type="button"
                          className="password-toggle"
                          onClick={() => setShowPassword((value) => !value)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          aria-pressed={showPassword}
                        >
                          {showPassword ? (
                            <EyeOff size={18} aria-hidden="true" />
                          ) : (
                            <Eye size={18} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="auth-links">
                      <Link to="/forgot-password" state={{ from: redirectTo }}>
                        Forgot password?
                      </Link>
                      <Link to="/signup" state={{ from: redirectTo }}>
                        Create account
                      </Link>
                    </div>

                    {error ? (
                      <p className="form-error" role="alert">
                        <AlertTriangle size={16} aria-hidden="true" />
                        <span>{error}</span>
                      </p>
                    ) : null}

                    {error && error.toLowerCase().includes('confirm your email') ? (
                      <p>
                        <Link to={`/check-email?email=${encodeURIComponent(email.trim())}`} state={{ from: redirectTo }}>
                          Resend the confirmation email
                        </Link>
                      </p>
                    ) : null}

                    <button
                      type="submit"
                      className="btn btn--primary btn--full btn--large"
                      disabled={submitting}
                    >
                      {submitting ? (
                        <LoaderCircle className="spin" size={19} aria-hidden="true" />
                      ) : null}
                      {submitting ? 'Signing in…' : 'Sign in'}
                      {!submitting ? <ArrowRight size={18} aria-hidden="true" /> : null}
                    </button>
                  </form>

                  {DEMO_MODE && demoAccounts.length > 0 ? (
                    <div className="demo-accounts">
                      <div className="demo-accounts__head">
                        <span className="sample-chip">Sample accounts</span>
                        <p>
                          Demo only — these are sample credentials, not real hospital
                          accounts. Tap one to fill the form.
                        </p>
                      </div>

                      <div className="demo-accounts__list">
                        {demoAccounts.map((account) => (
                          <button
                            key={account.email}
                            type="button"
                            className={`demo-account${email === account.email ? ' is-selected' : ''}`}
                            onClick={() => fillSampleAccount(account)}
                            disabled={submitting}
                          >
                            <span className="demo-account__avatar" aria-hidden="true">
                              <UserRound size={17} />
                            </span>
                            <span className="demo-account__info">
                              <strong>{account.label}</strong>
                              <small>
                                {account.email} · {account.description}
                              </small>
                            </span>
                            <span className="demo-account__use">
                              {email === account.email ? 'Filled' : 'Use'}
                            </span>
                          </button>
                        ))}
                      </div>

                      <p className="demo-accounts__password">
                        Password for both:{' '}
                        <code>{demoAccounts[0]?.password}</code>
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div role="tabpanel" id="panel-code" aria-labelledby="tab-code" className="form-stack">
                  {codeStep === 'email' ? (
                    <form className="form-stack" onSubmit={handleSendCode} noValidate>
                      <p className="code-form__hint">
                        We&apos;ll email you a {EMAIL_OTP_LENGTH}-digit code to sign in —
                        no password needed. Only existing accounts receive a code.
                      </p>
                      <div className="field">
                        <label htmlFor="code-login-email">Work email</label>
                        <div className="input-with-icon">
                          <UserRound size={18} aria-hidden="true" />
                          <input
                            id="code-login-email"
                            name="email"
                            type="email"
                            inputMode="email"
                            autoComplete="email"
                            autoCapitalize="none"
                            spellCheck="false"
                            placeholder="you@hospital.org"
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                            disabled={codeSending}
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

                      <button
                        type="submit"
                        className="btn btn--primary btn--full btn--large"
                        disabled={codeSending}
                      >
                        {codeSending ? <LoaderCircle className="spin" size={19} aria-hidden="true" /> : null}
                        {codeSending ? 'Sending…' : 'Send code'}
                        {!codeSending ? <ArrowRight size={18} aria-hidden="true" /> : null}
                      </button>

                      <div className="auth-links">
                        <Link to="/forgot-password" state={{ from: redirectTo }}>
                          Forgot password?
                        </Link>
                        <Link to="/signup" state={{ from: redirectTo }}>
                          Create account
                        </Link>
                      </div>
                    </form>
                  ) : (
                    <>
                      {codeNotice ? (
                        <p className="form-success" role="status">
                          <CheckCircle2 size={16} aria-hidden="true" />
                          <span>{codeNotice}</span>
                        </p>
                      ) : null}
                      <EmailCodeForm
                        email={codeEmail}
                        purpose="login"
                        label="Verify and sign in"
                        demoCode={demoCode}
                        onVerify={handleVerifyCode}
                        onResend={async () => {
                          const result = await sendEmailCode(codeEmail);
                          setDemoCode(result?.demoCode || '');
                          return result;
                        }}
                        onChangeEmail={() => {
                          setCodeStep('email');
                          setEmail(codeEmail);
                          setDemoCode('');
                          setError('');
                          setCodeNotice('');
                        }}
                        hint="Lost the code? Use “Resend code” below."
                      />
                    </>
                  )}
                </div>
              )}
            </div>

            <p className="login-help">
              Trouble signing in? Use &ldquo;Forgot password&rdquo; above, or contact
              your SoteriaER administrator. Staff and admin roles are assigned by
              an administrator only.
            </p>
          </div>
        </main>
      </div>
      <Call112 />
    </div>
  );
}
