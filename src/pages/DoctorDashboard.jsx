import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Download,
  FileText,
  LoaderCircle,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import AppHeader from '../components/AppHeader';
import Modal from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import {
  acceptInvite,
  addAvailability,
  cancelAppointment,
  completeDoctorAppointment,
  deleteAvailability,
  downloadCredentialPdf,
  fetchAppointmentNotes,
  fetchDoctorAvailability,
  fetchDoctorDashboard,
  fetchDoctorProfile,
  saveAppointmentNotes,
  updateDoctorProfile,
  uploadDoctorCredential,
} from '../lib/platformApi';
import {
  formatCurrencyMap,
  formatDateTime,
  formatMinor,
  statusLabel,
  toDateTimeLocal,
} from '../lib/money';

const MAX_PDF_BYTES = 5 * 1024 * 1024;

const ROLE_TABS = [
  { id: 'profile', label: 'Profile & credentials' },
  { id: 'availability', label: 'Availability' },
  { id: 'appointments', label: 'Consultations' },
];

function StatusBadge({ status }) {
  return <span className={`status-badge status-badge--${status}`}>{statusLabel(status)}</span>;
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

export default function DoctorDashboard() {
  const { token, user } = useAuth();
  const isDemo = Boolean(user?.isDemo);
  const [tab, setTab] = useState('profile');
  const [profile, setProfile] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    specialty: '',
    bio: '',
    consultationFeeNgn: '',
  });
  const [credentialFile, setCredentialFile] = useState(null);
  const [slotForm, setSlotForm] = useState({
    startsAt: toDateTimeLocal(24 * 60 * 60_000),
    endsAt: toDateTimeLocal(24 * 60 * 60_000 + 30 * 60_000),
  });

  const [notesTarget, setNotesTarget] = useState(null);
  const [notesText, setNotesText] = useState('');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');

  const loadAll = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [profileRes, dash, availability] = await Promise.all([
        fetchDoctorProfile(token),
        fetchDoctorDashboard(token),
        fetchDoctorAvailability(token),
      ]);
      const doctor = profileRes?.doctor || null;
      setProfile(doctor);
      setDashboard(dash);
      setSlots(Array.isArray(availability) ? availability : []);
      setForm({
        fullName: doctor?.fullName || '',
        phone: doctor?.phone || '',
        specialty: doctor?.specialty || '',
        bio: doctor?.bio || '',
        consultationFeeNgn: doctor?.consultationFeeNgn ? String(doctor.consultationFeeNgn) : '',
      });
    } catch (err) {
      setError(err?.message || "We couldn't load your doctor dashboard.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Accept a hospital invitation stored from sign-up, for doctors without a hospital.
  useEffect(() => {
    if (!token || loading || !profile || profile.hospitalId) return;
    let inviteToken = '';
    try {
      inviteToken = window.localStorage.getItem('soteriaer_invite_token') || '';
    } catch {
      inviteToken = '';
    }
    if (!inviteToken) return;
    let active = true;
    acceptInvite(token, inviteToken)
      .then(() => {
        if (!active) return;
        try {
          window.localStorage.removeItem('soteriaer_invite_token');
        } catch {
          // ignore
        }
        setNotice('Hospital invitation accepted.');
        return loadAll();
      })
      .catch(() => {
        // Leave the token in place so it can be retried after profile completion.
      });
    return () => {
      active = false;
    };
  }, [token, loading, profile, loadAll]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy('profile');
    setError('');
    try {
      const payload = { fullName: form.fullName.trim() };
      if (form.phone.trim()) payload.phone = form.phone.trim();
      if (form.specialty.trim()) payload.specialty = form.specialty.trim();
      if (form.bio.trim()) payload.bio = form.bio.trim();
      if (form.consultationFeeNgn) {
        payload.consultationFeeNgn = Number(form.consultationFeeNgn);
      }
      await updateDoctorProfile(token, payload);
      setNotice('Profile saved.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not save profile.');
    } finally {
      setBusy('');
    }
  };

  const uploadCredential = async (event) => {
    event.preventDefault();
    if (!credentialFile) {
      setError('Choose a PDF credential file first.');
      return;
    }
    if (!/\.pdf$/i.test(credentialFile.name)) {
      setError('Credentials must be a PDF file.');
      return;
    }
    if (credentialFile.size > MAX_PDF_BYTES) {
      setError('Credential PDF must be 5 MB or smaller.');
      return;
    }
    setBusy('credential');
    setError('');
    try {
      const dataBase64 = await readFileAsBase64(credentialFile);
      await uploadDoctorCredential(token, {
        fileName: credentialFile.name,
        dataBase64,
      });
      setCredentialFile(null);
      setNotice('Credential uploaded. It is encrypted and awaiting admin review.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not upload credential.');
    } finally {
      setBusy('');
    }
  };

  const addSlot = async (event) => {
    event.preventDefault();
    setBusy('slot');
    setError('');
    try {
      const startsAt = new Date(slotForm.startsAt).toISOString();
      const endsAt = new Date(slotForm.endsAt).toISOString();
      await addAvailability(token, { startsAt, endsAt });
      setNotice('Availability slot added.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not add that slot.');
    } finally {
      setBusy('');
    }
  };

  const removeSlot = async (slot) => {
    setBusy(`slot-${slot.id}`);
    setError('');
    try {
      await deleteAvailability(token, slot.id);
      setSlots((rows) => rows.filter((row) => row.id !== slot.id));
    } catch (err) {
      setError(err?.message || 'Could not remove that slot.');
    } finally {
      setBusy('');
    }
  };

  const completeAppointment = async (appointment) => {
    setBusy(`complete-${appointment.id}`);
    setError('');
    try {
      await completeDoctorAppointment(token, appointment.id);
      setNotice('Consultation marked as completed.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not complete the consultation.');
    } finally {
      setBusy('');
    }
  };

  const openNotes = async (appointment) => {
    setNotesTarget(appointment);
    setNotesText('');
    try {
      const result = await fetchAppointmentNotes(token, appointment.id);
      setNotesText(result?.notes || '');
    } catch (err) {
      setError(err?.message || 'Could not load notes.');
    }
  };

  const saveNotes = async () => {
    if (!notesTarget) return;
    setBusy('notes');
    setError('');
    try {
      await saveAppointmentNotes(token, notesTarget.id, notesText);
      setNotice('Notes saved (encrypted at rest).');
      setNotesTarget(null);
    } catch (err) {
      setError(err?.message || 'Could not save notes.');
    } finally {
      setBusy('');
    }
  };

  const submitCancel = async () => {
    if (!cancelTarget) return;
    setBusy('cancel');
    setError('');
    try {
      await cancelAppointment(token, cancelTarget.id, cancelReason);
      setCancelTarget(null);
      setCancelReason('');
      setNotice('Appointment cancelled.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not cancel.');
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return (
      <div className="app-page">
        <AppHeader />
        <main className="container app-main">
          <div className="state-panel" role="status">
            <LoaderCircle className="spin" size={28} aria-hidden="true" />
            <h1>Loading your doctor dashboard…</h1>
          </div>
        </main>
      </div>
    );
  }

  const stats = dashboard?.stats || {};
  const appointments = dashboard?.appointments || [];

  return (
    <div className="app-page">
      <AppHeader />
      <main className="container app-main">
        <div className="page-heading">
          <div className="page-heading__main">
            <p className="eyebrow">Doctor dashboard</p>
            <h1>Dr {profile?.fullName || user?.fullName || ''}</h1>
            <p className="page-heading__lead">
              Keep your credentials approved, publish availability and run virtual
              consultations.
            </p>
          </div>
          <div className="page-heading__actions">
            <button type="button" className="btn btn--outline" onClick={loadAll}>
              <RefreshCw size={16} aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>

        {isDemo ? (
          <div className="demo-banner" role="status">
            <AlertTriangle size={18} aria-hidden="true" />
            <p>
              <strong>Demo doctor account:</strong> this profile, availability and
              consultations are sample data. It is not a real clinician and no real
              patient can book it.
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

        {profile?.status !== 'approved' ? (
          <div className="callout callout--warning" role="status">
            <Clock3 size={18} aria-hidden="true" />
            <p>
              <strong>Verification status: {statusLabel(profile?.status || 'pending')}.</strong>{' '}
              {profile?.status === 'rejected'
                ? `Reason: ${profile.rejectionReason || 'Not provided'}. Upload a new PDF to resubmit.`
                : 'You are hidden from search and booking until a Soteria admin approves your credential PDF.'}
            </p>
          </div>
        ) : null}

        <div className="stats-grid">
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--green" aria-hidden="true">
              <CalendarClock size={20} />
            </span>
            <div>
              <span className="stat-card__label">Upcoming</span>
              <strong className="stat-card__value">{stats.upcoming ?? 0}</strong>
            </div>
          </div>
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--ink" aria-hidden="true">
              <BadgeCheck size={20} />
            </span>
            <div>
              <span className="stat-card__label">Completed</span>
              <strong className="stat-card__value">{stats.completed ?? 0}</strong>
            </div>
          </div>
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--amber" aria-hidden="true">
              <FileText size={20} />
            </span>
            <div>
              <span className="stat-card__label">Earnings</span>
              <strong className="stat-card__value stat-card__value--sm">
                {formatCurrencyMap(stats.earnings)}
              </strong>
            </div>
          </div>
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--green" aria-hidden="true">
              <Star size={20} />
            </span>
            <div>
              <span className="stat-card__label">
                {stats.averageRating != null
                  ? `Rating (${stats.ratingCount})`
                  : `Ratings (${stats.ratingCount || 0}/50)`}
              </span>
              <strong className="stat-card__value stat-card__value--sm">
                {stats.averageRating != null ? `${stats.averageRating} / 5` : 'Hidden until 50'}
              </strong>
            </div>
          </div>
        </div>
        <p className="stats-note">
          Platform commissions: {formatCurrencyMap(stats.platformCommissions)} · Donations
          processed: {formatCurrencyMap(stats.donations)}
        </p>

        <nav className="portal-tabs" aria-label="Doctor sections">
          {ROLE_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`portal-tab${tab === item.id ? ' is-active' : ''}`}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {tab === 'profile' ? (
          <div className="portal-grid">
            <section className="panel" aria-labelledby="doctor-profile-title">
              <div className="panel__head">
                <div>
                  <h2 id="doctor-profile-title">Professional profile</h2>
                  <p>Approved, public-facing details and your consultation fee.</p>
                </div>
              </div>
              <form className="form-stack" onSubmit={saveProfile} noValidate>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="doc-name">Full name</label>
                    <input
                      id="doc-name"
                      type="text"
                      value={form.fullName}
                      onChange={(event) => setForm((f) => ({ ...f, fullName: event.target.value }))}
                      disabled={busy === 'profile'}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="doc-phone">Phone</label>
                    <input
                      id="doc-phone"
                      type="tel"
                      value={form.phone}
                      onChange={(event) => setForm((f) => ({ ...f, phone: event.target.value }))}
                      disabled={busy === 'profile'}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="doc-specialty">Specialty</label>
                    <input
                      id="doc-specialty"
                      type="text"
                      value={form.specialty}
                      onChange={(event) => setForm((f) => ({ ...f, specialty: event.target.value }))}
                      disabled={busy === 'profile'}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="doc-fee">Consultation fee (NGN)</label>
                    <input
                      id="doc-fee"
                      type="number"
                      min="100"
                      step="50"
                      value={form.consultationFeeNgn}
                      onChange={(event) =>
                        setForm((f) => ({ ...f, consultationFeeNgn: event.target.value }))
                      }
                      disabled={busy === 'profile'}
                    />
                    <span className="field-hint">
                      USD price is converted automatically by the platform.
                    </span>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="doc-bio">Bio</label>
                  <textarea
                    id="doc-bio"
                    rows={4}
                    maxLength={2000}
                    value={form.bio}
                    onChange={(event) => setForm((f) => ({ ...f, bio: event.target.value }))}
                    disabled={busy === 'profile'}
                  />
                </div>
                <button type="submit" className="btn btn--primary" disabled={busy === 'profile'}>
                  {busy === 'profile' ? (
                    <LoaderCircle className="spin" size={16} aria-hidden="true" />
                  ) : null}
                  Save profile
                </button>
              </form>
            </section>

            <section className="panel" aria-labelledby="doctor-credential-title">
              <div className="panel__head">
                <div>
                  <h2 id="doctor-credential-title">Credential verification</h2>
                  <p>
                    PDF only, up to 5 MB. Files are encrypted on the server and kept in
                    private storage.
                  </p>
                </div>
                <StatusBadge status={profile?.status || 'pending'} />
              </div>

              {profile?.credential ? (
                <div className="portal-card">
                  <div className="portal-card__head">
                    <div>
                      <h3>{profile.credential.fileName}</h3>
                      <p>
                        Uploaded {formatDateTime(profile.credential.uploadedAt)} ·{' '}
                        {Math.round((profile.credential.sizeBytes || 0) / 1024)} KB
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() =>
                        downloadCredentialPdf(
                          token,
                          '/api/doctor/credentials/file',
                          profile.credential.fileName || 'credential.pdf',
                        ).catch((err) => setError(err?.message || 'Download failed.'))
                      }
                    >
                      <Download size={15} aria-hidden="true" /> Download
                    </button>
                  </div>
                </div>
              ) : (
                <p className="field-hint">No credential uploaded yet.</p>
              )}

              <form className="form-stack" onSubmit={uploadCredential} noValidate>
                <div className="field">
                  <label htmlFor="credential-file">Upload credential PDF</label>
                  <input
                    id="credential-file"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(event) => setCredentialFile(event.target.files?.[0] || null)}
                    disabled={busy === 'credential'}
                  />
                  <span className="field-hint">
                    {credentialFile
                      ? `${credentialFile.name} · ${Math.round(credentialFile.size / 1024)} KB`
                      : 'Uploading a new file resets status to pending review.'}
                  </span>
                </div>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={busy === 'credential' || !credentialFile}
                >
                  {busy === 'credential' ? (
                    <LoaderCircle className="spin" size={16} aria-hidden="true" />
                  ) : (
                    <Upload size={16} aria-hidden="true" />
                  )}
                  Upload credential
                </button>
              </form>
            </section>
          </div>
        ) : null}

        {tab === 'availability' ? (
          <div className="portal-grid">
            <section className="panel" aria-labelledby="slot-form-title">
              <div className="panel__head">
                <div>
                  <h2 id="slot-form-title">Add availability</h2>
                  <p>Patients can book any open slot. 15 minutes to 8 hours long.</p>
                </div>
              </div>
              <form className="form-stack" onSubmit={addSlot} noValidate>
                <div className="field">
                  <label htmlFor="slot-start">Starts at</label>
                  <input
                    id="slot-start"
                    type="datetime-local"
                    value={slotForm.startsAt}
                    onChange={(event) => setSlotForm((f) => ({ ...f, startsAt: event.target.value }))}
                    disabled={busy === 'slot'}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="slot-end">Ends at</label>
                  <input
                    id="slot-end"
                    type="datetime-local"
                    value={slotForm.endsAt}
                    onChange={(event) => setSlotForm((f) => ({ ...f, endsAt: event.target.value }))}
                    disabled={busy === 'slot'}
                    required
                  />
                </div>
                <button type="submit" className="btn btn--primary" disabled={busy === 'slot'}>
                  {busy === 'slot' ? (
                    <LoaderCircle className="spin" size={16} aria-hidden="true" />
                  ) : (
                    <Plus size={16} aria-hidden="true" />
                  )}
                  Add slot
                </button>
              </form>
            </section>
            <section className="panel" aria-labelledby="slots-title">
              <div className="panel__head">
                <div>
                  <h2 id="slots-title">Your slots</h2>
                  <p>Booked slots cannot be removed.</p>
                </div>
              </div>
              {slots.length === 0 ? (
                <p className="field-hint">No availability published yet.</p>
              ) : (
                <ul className="portal-list">
                  {slots.map((slot) => (
                    <li key={slot.id} className="portal-card portal-card--row">
                      <div>
                        <strong>{formatDateTime(slot.startsAt)}</strong>
                        <p className="field-hint">to {formatDateTime(slot.endsAt)}</p>
                      </div>
                      <div className="portal-card__actions">
                        {slot.booked ? (
                          <span className="tag">Booked</span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn--danger-ghost btn--sm"
                            onClick={() => removeSlot(slot)}
                            disabled={busy === `slot-${slot.id}`}
                          >
                            <Trash2 size={14} aria-hidden="true" /> Remove
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}

        {tab === 'appointments' ? (
          <section className="panel" aria-labelledby="doctor-appointments-title">
            <div className="panel__head">
              <div>
                <h2 id="doctor-appointments-title">Consultations</h2>
                <p>Join confirmed calls, complete them and keep encrypted notes.</p>
              </div>
            </div>
            {appointments.length === 0 ? (
              <p className="field-hint">No consultations booked yet.</p>
            ) : (
              <ul className="portal-list">
                {appointments.map((appt) => (
                  <li key={appt.id} className="portal-card">
                    <div className="portal-card__head">
                      <div>
                        <h3>
                          {appt.patientName || 'Patient'}{' '}
                          {appt.isEmergency ? (
                            <span className="tag tag--emergency">Emergency</span>
                          ) : null}
                        </h3>
                        <p>{formatDateTime(appt.startsAt)}</p>
                      </div>
                      <div className="portal-card__aside">
                        <StatusBadge status={appt.status} />
                        <span className="field-hint">{statusLabel(appt.paymentStatus)}</span>
                      </div>
                    </div>
                    {!appt.isEmergency ? (
                      <p className="field-hint">
                        Fee {formatMinor(appt.feeMinor, appt.currency)} · Your share{' '}
                        {formatMinor(appt.doctorShareMinor, appt.currency)}
                        {appt.hospitalShareMinor
                          ? ` · Hospital ${formatMinor(appt.hospitalShareMinor, appt.currency)}`
                          : ''}
                      </p>
                    ) : (
                      <p className="field-hint">Free emergency consultation</p>
                    )}
                    {appt.videoLink && appt.status === 'confirmed' ? (
                      <p>
                        <a
                          className="btn btn--outline btn--sm"
                          href={appt.videoLink}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Video size={15} aria-hidden="true" /> Join video call
                        </a>
                      </p>
                    ) : null}
                    <div className="portal-card__actions">
                      {appt.status === 'confirmed' ? (
                        <>
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            onClick={() => completeAppointment(appt)}
                            disabled={busy === `complete-${appt.id}`}
                          >
                            {busy === `complete-${appt.id}` ? (
                              <LoaderCircle className="spin" size={15} aria-hidden="true" />
                            ) : (
                              <CheckCircle2 size={15} aria-hidden="true" />
                            )}
                            Mark completed
                          </button>
                          <button
                            type="button"
                            className="btn btn--danger-ghost btn--sm"
                            onClick={() => {
                              setCancelTarget(appt);
                              setCancelReason('');
                            }}
                          >
                            Cancel
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => openNotes(appt)}
                      >
                        <FileText size={15} aria-hidden="true" /> Notes
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <Modal
          open={Boolean(notesTarget)}
          onClose={() => setNotesTarget(null)}
          title="Consultation notes"
        >
          <div className="form-stack">
            <p className="field-hint">
              Notes are encrypted with AES-256-GCM and visible to you and the patient.
            </p>
            <div className="field">
              <label htmlFor="doctor-notes">Private notes</label>
              <textarea
                id="doctor-notes"
                rows={7}
                maxLength={20000}
                value={notesText}
                onChange={(event) => setNotesText(event.target.value)}
              />
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => setNotesTarget(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={saveNotes}
                disabled={busy === 'notes'}
              >
                {busy === 'notes' ? (
                  <LoaderCircle className="spin" size={16} aria-hidden="true" />
                ) : null}
                Save notes
              </button>
            </div>
          </div>
        </Modal>

        <Modal
          open={Boolean(cancelTarget)}
          onClose={() => setCancelTarget(null)}
          title="Cancel consultation"
        >
          <div className="form-stack">
            <p>Paid consultations are refunded in full to the patient.</p>
            <div className="field">
              <label htmlFor="doctor-cancel-reason">Reason (optional)</label>
              <input
                id="doctor-cancel-reason"
                type="text"
                maxLength={500}
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
              />
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => setCancelTarget(null)}
              >
                Keep consultation
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={submitCancel}
                disabled={busy === 'cancel'}
              >
                {busy === 'cancel' ? (
                  <LoaderCircle className="spin" size={16} aria-hidden="true" />
                ) : null}
                Cancel consultation
              </button>
            </div>
          </div>
        </Modal>
      </main>
    </div>
  );
}
