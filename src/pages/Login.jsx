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
  Radio,
  UserRound,
} from 'lucide-react';
import Logo from '../components/Logo';
import Call112 from '../components/Call112';
import { useAuth } from '../context/AuthContext';
import { DEMO_MODE } from '../lib/config';
import { SUPABASE_CONFIGURED } from '../lib/supabase';

function safeRedirect(from) {
  if (
    typeof from === 'string' &&
    from.startsWith('/') &&
    !from.startsWith('//') &&
    !from.startsWith('/login')
  ) {
    return from;
  }
  return '/staff';
}

export default function Login() {
  const { isAuthenticated, signIn, demoAccounts } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const redirectTo = safeRedirect(location.state?.from);

  if (isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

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
      await signIn(cleanEmail, password);
      navigate(redirectTo, { replace: true });
    } catch (signInError) {
      setError(
        signInError?.message || 'Sign in failed. Check your details and try again.',
      );
      setSubmitting(false);
    }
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
                <p className="eyebrow">Staff access</p>
                <h2>Sign in to your hospital dashboard</h2>
                <p>
                  Use the account provided by your hospital or SoteriaER
                  administrator.
                </p>
              </div>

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

                {error ? (
                  <p className="form-error" role="alert">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <span>{error}</span>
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

            <p className="login-help">
              Trouble signing in? Contact your SoteriaER administrator. Access is
              only for authorised hospital staff.
            </p>
          </div>
        </main>
      </div>
      <Call112 />
    </div>
  );
}
