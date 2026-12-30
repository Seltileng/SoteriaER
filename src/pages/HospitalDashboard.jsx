import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Copy,
  LoaderCircle,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  UserMinus,
} from 'lucide-react';
import AppHeader from '../components/AppHeader';
import { useAuth } from '../context/AuthContext';
import {
  fetchHospitalDashboard,
  inviteHospitalDoctor,
  onboardHospital,
  removeHospitalDoctor,
  revokeHospitalInvite,
} from '../lib/platformApi';
import { formatCurrencyMap, formatDateTime, statusLabel } from '../lib/money';

function StatusBadge({ status }) {
  return <span className={`status-badge status-badge--${status}`}>{statusLabel(status)}</span>;
}

export default function HospitalDashboard() {
  const { token, user } = useAuth();
  const isDemo = Boolean(user?.isDemo);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  const [onboardForm, setOnboardForm] = useState({ name: '', phone: '', lat: '', lng: '' });
  const [inviteForm, setInviteForm] = useState({ email: '', fullName: '' });
  const [copiedId, setCopiedId] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const result = await fetchHospitalDashboard(token);
      setData(result);
    } catch (err) {
      setError(err?.message || "We couldn't load your hospital dashboard.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const submitOnboard = async (event) => {
    event.preventDefault();
    setBusy('onboard');
    setError('');
    try {
      await onboardHospital(token, {
        name: onboardForm.name.trim(),
        phone: onboardForm.phone.trim(),
        lat: Number(onboardForm.lat),
        lng: Number(onboardForm.lng),
      });
      setNotice('Hospital submitted for verification.');
      await load();
    } catch (err) {
      setError(err?.message || 'Could not submit hospital details.');
    } finally {
      setBusy('');
    }
  };

  const submitInvite = async (event) => {
    event.preventDefault();
    setBusy('invite');
    setError('');
    try {
      await inviteHospitalDoctor(token, {
        email: inviteForm.email.trim().toLowerCase(),
        fullName: inviteForm.fullName.trim(),
      });
      setInviteForm({ email: '', fullName: '' });
      setNotice('Doctor invitation created.');
      await load();
    } catch (err) {
      setError(err?.message || 'Could not create invitation.');
    } finally {
      setBusy('');
    }
  };

  const revokeInvite = async (invite) => {
    setBusy(`invite-${invite.id}`);
    setError('');
    try {
      await revokeHospitalInvite(token, invite.id);
      await load();
    } catch (err) {
      setError(err?.message || 'Could not revoke invitation.');
    } finally {
      setBusy('');
    }
  };

  const removeDoctor = async (doctor) => {
    if (!window.confirm(`Remove Dr ${doctor.fullName} from this hospital?`)) return;
    setBusy(`doctor-${doctor.id}`);
    setError('');
    try {
      await removeHospitalDoctor(token, doctor.id);
      setNotice('Doctor removed from your hospital team.');
      await load();
    } catch (err) {
      setError(err?.message || 'Could not remove doctor.');
    } finally {
      setBusy('');
    }
  };

  const copyInvite = async (invite) => {
    const url = `${window.location.origin}${invite.invitePath}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(invite.id);
      window.setTimeout(() => setCopiedId(''), 2000);
    } catch {
      setError(`Copy this link: ${url}`);
    }
  };

  if (loading) {
    return (
      <div className="app-page">
        <AppHeader />
        <main className="container app-main">
          <div className="state-panel" role="status">
            <LoaderCircle className="spin" size={28} aria-hidden="true" />
            <h1>Loading your hospital dashboard…</h1>
          </div>
        </main>
      </div>
    );
  }

  const hospital = data?.hospital || null;

  if (!hospital) {
    return (
      <div className="app-page">
        <AppHeader />
        <main className="container app-main">
          <div className="page-heading">
            <div className="page-heading__main">
              <p className="eyebrow">Hospital dashboard</p>
              <h1>Register your hospital</h1>
              <p className="page-heading__lead">
                Add your hospital details. Your listing goes live only after a Soteria
                admin verifies it, then you can invite your doctors.
              </p>
            </div>
          </div>
          {error ? (
            <p className="form-error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{error}</span>
            </p>
          ) : null}
          <section className="panel">
            <form className="form-stack" onSubmit={submitOnboard} noValidate>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="hospital-name">Hospital name</label>
                  <input
                    id="hospital-name"
                    type="text"
                    value={onboardForm.name}
                    onChange={(event) =>
                      setOnboardForm((f) => ({ ...f, name: event.target.value }))
                    }
                    disabled={busy === 'onboard'}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="hospital-phone">Phone</label>
                  <input
                    id="hospital-phone"
                    type="tel"
                    value={onboardForm.phone}
                    onChange={(event) =>
                      setOnboardForm((f) => ({ ...f, phone: event.target.value }))
                    }
                    disabled={busy === 'onboard'}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="hospital-lat">Latitude</label>
                  <input
                    id="hospital-lat"
                    type="number"
                    step="any"
                    min="-90"
                    max="90"
                    placeholder="e.g. 6.5244"
                    value={onboardForm.lat}
                    onChange={(event) =>
                      setOnboardForm((f) => ({ ...f, lat: event.target.value }))
                    }
                    disabled={busy === 'onboard'}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="hospital-lng">Longitude</label>
                  <input
                    id="hospital-lng"
                    type="number"
                    step="any"
                    min="-180"
                    max="180"
                    placeholder="e.g. 3.3792"
                    value={onboardForm.lng}
                    onChange={(event) =>
                      setOnboardForm((f) => ({ ...f, lng: event.target.value }))
                    }
                    disabled={busy === 'onboard'}
                    required
                  />
                </div>
              </div>
              <p className="field-hint">
                Coordinates work worldwide (latitude -90 to 90, longitude -180 to 180) and power public emergency search.
              </p>
              <button type="submit" className="btn btn--primary" disabled={busy === 'onboard'}>
                {busy === 'onboard' ? (
                  <LoaderCircle className="spin" size={16} aria-hidden="true" />
                ) : (
                  <Building2 size={16} aria-hidden="true" />
                )}
                Submit for verification
              </button>
            </form>
          </section>
        </main>
      </div>
    );
  }

  const doctors = data?.doctors || [];
  const invites = data?.invites || [];
  const appointments = data?.appointments || [];
  const stats = data?.stats || {};
  const pendingInvites = invites.filter((invite) => invite.status === 'pending');

  return (
    <div className="app-page">
      <AppHeader />
      <main className="container app-main">
        <div className="page-heading">
          <div className="page-heading__main">
            <p className="eyebrow">Hospital dashboard</p>
            <h1>{hospital.name}</h1>
            <p className="page-heading__lead">
              Manage your doctors, invitations and consultation earnings. Hospital staff
              can update emergency capacity on the staff dashboard.
            </p>
          </div>
          <div className="page-heading__actions">
            <Link to="/staff" className="btn btn--outline">
              Emergency status
            </Link>
            <button type="button" className="btn btn--outline" onClick={load}>
              <RefreshCw size={16} aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>

        {isDemo ? (
          <div className="demo-banner" role="status">
            <AlertTriangle size={18} aria-hidden="true" />
            <p>
              <strong>Demo hospital account:</strong> this is a made-up demo hospital.
              Its doctors, invitations and appointments are sample data only and never
              reach real people.
            </p>
          </div>
        ) : null}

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

        {!hospital.verified ? (
          <div className="callout callout--warning" role="status">
            <ShieldCheck size={18} aria-hidden="true" />
            <p>
              <strong>Awaiting platform verification.</strong> Your hospital is not
              public yet and your doctors cannot be booked until a Soteria admin
              verifies it.
            </p>
          </div>
        ) : (
          <p className="form-success" role="status">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Verified hospital — visible in public emergency search.</span>
          </p>
        )}

        <div className="stats-grid">
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--green" aria-hidden="true">
              <CheckCircle2 size={20} />
            </span>
            <div>
              <span className="stat-card__label">Doctors</span>
              <strong className="stat-card__value">{stats.doctors ?? doctors.length}</strong>
            </div>
          </div>
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--amber" aria-hidden="true">
              <ShieldCheck size={20} />
            </span>
            <div>
              <span className="stat-card__label">Not yet approved</span>
              <strong className="stat-card__value">{stats.pendingDoctors ?? 0}</strong>
            </div>
          </div>
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--ink" aria-hidden="true">
              <UserMinus size={20} />
            </span>
            <div>
              <span className="stat-card__label">Upcoming</span>
              <strong className="stat-card__value">{stats.upcoming ?? 0}</strong>
            </div>
          </div>
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--green" aria-hidden="true">
              <Building2 size={20} />
            </span>
            <div>
              <span className="stat-card__label">Hospital earnings (1%)</span>
              <strong className="stat-card__value stat-card__value--sm">
                {formatCurrencyMap(stats.earnings)}
              </strong>
            </div>
          </div>
        </div>

        <div className="portal-grid">
          <section className="panel" aria-labelledby="hospital-doctors-title">
            <div className="panel__head">
              <div>
                <h2 id="hospital-doctors-title">Your doctors</h2>
                <p>Affiliated doctors earn you 1% of their consultation fees.</p>
              </div>
            </div>
            {doctors.length === 0 ? (
              <p className="field-hint">
                No doctors yet. Invite one with the form on the right.
              </p>
            ) : (
              <ul className="portal-list">
                {doctors.map((doctor) => (
                  <li key={doctor.id} className="portal-card portal-card--row">
                    <div>
                      <h3>Dr {doctor.fullName || 'Doctor'}</h3>
                      <p className="field-hint">
                        {doctor.email || 'No email'} · {doctor.specialty || 'General practice'}
                      </p>
                    </div>
                    <div className="portal-card__actions">
                      <StatusBadge status={doctor.status} />
                      <button
                        type="button"
                        className="btn btn--danger-ghost btn--sm"
                        onClick={() => removeDoctor(doctor)}
                        disabled={busy === `doctor-${doctor.id}`}
                      >
                        <Trash2 size={14} aria-hidden="true" /> Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="hospital-invite-title">
            <div className="panel__head">
              <div>
                <h2 id="hospital-invite-title">Invite a doctor</h2>
                <p>They create a doctor account with this email and join your hospital.</p>
              </div>
            </div>
            <form className="form-stack" onSubmit={submitInvite} noValidate>
              <div className="field">
                <label htmlFor="invite-email">Doctor email</label>
                <div className="input-with-icon">
                  <Mail size={18} aria-hidden="true" />
                  <input
                    id="invite-email"
                    type="email"
                    value={inviteForm.email}
                    onChange={(event) =>
                      setInviteForm((f) => ({ ...f, email: event.target.value }))
                    }
                    disabled={busy === 'invite'}
                    required
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="invite-name">Doctor name</label>
                <input
                  id="invite-name"
                  type="text"
                  value={inviteForm.fullName}
                  onChange={(event) =>
                    setInviteForm((f) => ({ ...f, fullName: event.target.value }))
                  }
                  disabled={busy === 'invite'}
                  required
                />
              </div>
              <button type="submit" className="btn btn--primary" disabled={busy === 'invite'}>
                {busy === 'invite' ? (
                  <LoaderCircle className="spin" size={16} aria-hidden="true" />
                ) : (
                  <Send size={16} aria-hidden="true" />
                )}
                Create invitation
              </button>
            </form>

            {invites.length > 0 ? (
              <div className="invite-list">
                <h3>Invitations</h3>
                <ul className="portal-list">
                  {invites.map((invite) => (
                    <li key={invite.id} className="portal-card">
                      <div className="portal-card__head">
                        <div>
                          <strong>{invite.email}</strong>
                          <p className="field-hint">
                            {statusLabel(invite.status)} · expires {formatDateTime(invite.expiresAt)}
                          </p>
                        </div>
                        {invite.status === 'pending' ? (
                          <div className="portal-card__actions">
                            <button
                              type="button"
                              className="btn btn--outline btn--sm"
                              onClick={() => copyInvite(invite)}
                            >
                              <Copy size={14} aria-hidden="true" />
                              {copiedId === invite.id ? 'Copied' : 'Copy link'}
                            </button>
                            <button
                              type="button"
                              className="btn btn--danger-ghost btn--sm"
                              onClick={() => revokeInvite(invite)}
                              disabled={busy === `invite-${invite.id}`}
                            >
                              Revoke
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
                {pendingInvites.length > 0 ? (
                  <p className="field-hint">
                    Share the invitation link with the doctor. It opens the doctor sign-up
                    page with their email prefilled.
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>

        <section className="panel" aria-labelledby="hospital-appointments-title">
          <div className="panel__head">
            <div>
              <h2 id="hospital-appointments-title">Consultations</h2>
              <p>Appointments booked with your affiliated doctors.</p>
            </div>
          </div>
          {appointments.length === 0 ? (
            <p className="field-hint">No consultations have been booked yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Patient</th>
                    <th>Doctor</th>
                    <th>Status</th>
                    <th>Fee</th>
                  </tr>
                </thead>
                <tbody>
                  {appointments.map((appt) => (
                    <tr key={appt.id}>
                      <td>{formatDateTime(appt.startsAt)}</td>
                      <td>{appt.patientName || 'Patient'}</td>
                      <td>Dr {appt.doctorName || 'Doctor'}</td>
                      <td>
                        <StatusBadge status={appt.status} />
                      </td>
                      <td>
                        {appt.isEmergency
                          ? 'Free'
                          : `${appt.currency} ${(appt.feeMinor / 100).toLocaleString()}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
