import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  LoaderCircle,
  Mail,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import PasswordField from '../components/PasswordField';
import { useAuth } from '../context/AuthContext';
import { PASSWORD_MIN_LENGTH } from '../lib/auth';
import { codeCooldownKey, startCodeCooldown } from '../lib/otp';
import { SUPABASE_CONFIGURED } from '../lib/supabase';
import { ACCOUNT_TYPES, dashboardPathFor } from '../lib/roles';
import { acceptInvite, fetchInvite } from '../lib/platformApi';

const TYPE_ICONS = {
  patient: UserRound,
  doctor: Stethoscope,
  hospital: Building2,
};

function normalizeType(value) {
  return ACCOUNT_TYPES.some((type) => type.id === value) ? value : 'patient';
}

export default function SignUp() {
  const { isAuthenticated, role, signUp } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite') || '';
  const initialType = normalizeType(searchParams.get('type') || (inviteToken ? 'doctor' : 'patient'));

  const [accountType, setAccountType] = useState(initialType);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [consent, setConsent] = useState(false);
  const [inviteInfo, setInviteInfo] = useState(null);
  const [inviteError, setInviteError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!inviteToken) return undefined;
    let active = true;
    fetchInvite(inviteToken)
      .then((info) => {
        if (!active) return;
        setInviteInfo(info);
        setEmail(info.email || '');
        setFullName(info.fullName || '');
        setAccountType('doctor');
      })
      .catch((err) => {
        if (active) setInviteError(err?.message || 'This invite link is no longer valid.');
      });
    return () => {
      active = false;
    };
  }, [inviteToken]);

  if (isAuthenticated) {
    return <Navigate to={location.state?.from || dashboardPathFor(role)} replace />;
  }

  const activeType = ACCOUNT_TYPES.find((type) => type.id === accountType) || ACCOUNT_TYPES[0];

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName) return setError('Enter your full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return setError('Enter a valid email address.');
    }
    if (password.length < PASSWORD_MIN_LENGTH) {
      return setError(`Password needs at least ${PASSWORD_MIN_LENGTH} characters.`);
    }
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!consent) {
      return setError('Please accept the privacy notice to create an account.');
    }
    if (inviteToken && inviteInfo && cleanEmail !== String(inviteInfo.email).toLowerCase()) {
      return setError('Sign up with the email address that received the invite.');
    }

    setSubmitting(true);
    setError('');
    try {
      if (inviteToken) {
        try {
          window.localStorage.setItem('soteriaer_invite_token', inviteToken);
        } catch {
          // ignore storage failures
        }
      }
      const result = await signUp({
        fullName: cleanName,
        email: cleanEmail,
        password,
        accountType,
        inviteToken,
        consentVersion: '2026-12-29',
      });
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
          },
        });
      } else {
        // Confirmation disabled: already signed in. Accept hospital invite if present.
        if (inviteToken) {
          try {
            const sessionToken = result?.session?.access_token;
            if (sessionToken) await acceptInvite(sessionToken, inviteToken);
            window.localStorage.removeItem('soteriaer_invite_token');
          } catch {
            // Doctor dashboard will retry accepting the stored invite after sign-in.
          }
        }
        navigate(location.state?.from || dashboardPathFor(result?.role || role || 'user'), { replace: true });
      }
    } catch (signUpError) {
      setError(signUpError?.message || 'Sign-up failed. Please try again.');
      setSubmitting(false);
    }
  };

  const Icon = TYPE_ICONS[accountType] || UserRound;

  return (
    <AuthLayout
      eyebrow={activeType.eyebrow}
      title={activeType.id === 'patient' ? 'Create a patient account' : `Sign up as a ${activeType.label.toLowerCase()}`}
      description={activeType.description}
      footer={
        <>
          Already have an account?{' '}
          <Link to={`/login?type=${accountType === 'hospital' ? 'hospital' : accountType}`} state={location.state}>
            Log in
          </Link>
        </>
      }
    >
      {!SUPABASE_CONFIGURED ? (
        <div className="callout callout--danger" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <p>
            Sign-up is not configured yet. Add <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code>.
          </p>
        </div>
      ) : null}

      {inviteToken ? (
        inviteInfo ? (
          <p className="form-success" role="status">
            <Building2 size={16} aria-hidden="true" />
            <span>
              Invited by <strong>{inviteInfo.hospitalName}</strong>. Create your doctor
              account with {inviteInfo.email}.
            </span>
          </p>
        ) : inviteError ? (
          <p className="form-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{inviteError}</span>
          </p>
        ) : null
      ) : (
        <div className="account-type-grid" role="group" aria-label="Account type">
          {ACCOUNT_TYPES.map((type) => {
            const TypeIcon = TYPE_ICONS[type.id];
            return (
              <button
                key={type.id}
                type="button"
                className={`account-type${accountType === type.id ? ' is-active' : ''}`}
                aria-pressed={accountType === type.id}
                onClick={() => {
                  setAccountType(type.id);
                  setError('');
                }}
                disabled={submitting}
              >
                <TypeIcon size={18} aria-hidden="true" />
                <span>{type.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="signup-name">
            {accountType === 'hospital' ? 'Contact person name' : 'Full name'}
          </label>
          <div className="input-with-icon">
            <Icon size={18} aria-hidden="true" />
            <input
              id="signup-name"
              name="fullName"
              type="text"
              autoComplete="name"
              placeholder={accountType === 'hospital' ? 'Hospital administrator name' : 'Your full name'}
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
              disabled={submitting || Boolean(inviteInfo)}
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

        {accountType === 'doctor' ? (
          <p className="field-hint">
            After signing up you will upload your credential PDF. Doctors stay hidden
            from search and booking until a Soteria admin approves them.
          </p>
        ) : null}
        {accountType === 'hospital' ? (
          <p className="field-hint">
            After signing up you will enter your hospital details. Your hospital goes
            live only after a Soteria admin verifies it.
          </p>
        ) : null}

        <label className="consent-check">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            disabled={submitting}
            required
          />
          <span>
            I agree to SoteriaER storing and processing my information under the{' '}
            <Link to="/privacy" target="_blank" rel="noreferrer">
              privacy notice
            </Link>{' '}
            and the Nigeria Data Protection Act. You can request access or deletion
            at any time.
          </span>
        </label>

        {error ? (
          <p className="form-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}

        <button type="submit" className="btn btn--primary btn--full btn--large" disabled={submitting}>
          {submitting ? <LoaderCircle className="spin" size={19} aria-hidden="true" /> : null}
          {submitting ? 'Creating account…' : `Create ${accountType} account`}
          {!submitting ? <ArrowRight size={18} aria-hidden="true" /> : null}
        </button>
      </form>
    </AuthLayout>
  );
}
