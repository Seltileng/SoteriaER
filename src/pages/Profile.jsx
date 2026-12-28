import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, LoaderCircle, Mail, Phone, UserRound } from 'lucide-react';
import AppHeader from '../components/AppHeader';
import DemoBanner from '../components/DemoBanner';
import { useAuth } from '../context/AuthContext';
import { DEMO_MODE } from '../lib/config';

export default function Profile() {
  const { user, profile, role, updateProfile } = useAuth();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setFullName(profile?.full_name || user?.fullName || user?.user_metadata?.full_name || '');
    setPhone(profile?.phone || user?.phone || user?.user_metadata?.phone || '');
  }, [profile, user]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await updateProfile({ fullName, phone });
      setNotice('Profile saved.');
    } catch (saveError) {
      setError(saveError?.message || "Your profile couldn't be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="app-page">
      <AppHeader />

      {DEMO_MODE ? (
        <div className="container app-banner">
          <DemoBanner>Sample profile. Changes are saved only in this browser.</DemoBanner>
        </div>
      ) : null}

      <main className="container app-main">
        <div className="page-heading">
          <div className="page-heading__main">
            <p className="eyebrow">Profile</p>
            <h1>Your profile</h1>
            <p className="page-heading__lead">
              Your email is used for sign-in. Phone number is optional and can be
              added here later — it is not needed to sign up.
            </p>
          </div>
        </div>

        <div className="profile-grid">
          <section className="panel" aria-labelledby="profile-details-title">
            <div className="panel__head">
              <div>
                <h2 id="profile-details-title">Details</h2>
                <p>Only you can see and change this information.</p>
              </div>
            </div>

            <form className="form-stack" onSubmit={handleSubmit} noValidate>
              <div className="field">
                <label htmlFor="profile-name">Full name</label>
                <div className="input-with-icon">
                  <UserRound size={18} aria-hidden="true" />
                  <input
                    id="profile-name"
                    name="fullName"
                    type="text"
                    autoComplete="name"
                    placeholder="Your full name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    disabled={saving}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="profile-phone">
                  Phone number <span className="field__optional">Optional — add later</span>
                </label>
                <div className="input-with-icon">
                  <Phone size={18} aria-hidden="true" />
                  <input
                    id="profile-phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="+234 …"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={saving}
                  />
                </div>
              </div>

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

              <button type="submit" className="btn btn--primary btn--large" disabled={saving}>
                {saving ? <LoaderCircle className="spin" size={19} aria-hidden="true" /> : null}
                {saving ? 'Saving…' : 'Save profile'}
              </button>
            </form>
          </section>

          <section className="panel" aria-labelledby="profile-account-title">
            <div className="panel__head">
              <div>
                <h2 id="profile-account-title">Account</h2>
                <p>Your role is assigned by an administrator.</p>
              </div>
            </div>
            <dl className="profile-facts">
              <div>
                <dt>Email</dt>
                <dd>
                  <Mail size={14} aria-hidden="true" /> {user?.email || '—'}
                </dd>
              </div>
              <div>
                <dt>Role</dt>
                <dd style={{ textTransform: 'capitalize' }}>{role || 'user'}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>{profile?.phone || phone || 'Not added yet'}</dd>
              </div>
            </dl>
            <p className="field-hint">
              Only an admin can change a role to staff or admin. New accounts
              start as &ldquo;user&rdquo;.
              {role === 'staff' || role === 'admin'
                ? ' Your hospital tools are in the header menu above.'
                : ''}
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
