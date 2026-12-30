import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileText,
  HeartPulse,
  LoaderCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  Stethoscope,
  Video,
} from 'lucide-react';
import AppHeader from '../components/AppHeader';
import Modal from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import {
  cancelAppointment,
  createAppointment,
  createReport,
  fetchCauses,
  fetchDoctorAvailability,
  fetchDoctors,
  fetchMyReports,
  fetchPatientDashboard,
  fetchPatientProfile,
  fetchPatientReceipts,
  fetchAppointmentNotes,
  initializePayment,
  rateAppointment,
  rescheduleAppointment,
  updatePatientProfile,
  verifyPayment,
} from '../lib/platformApi';
import { formatCurrencyMap, formatDateTime, formatMinor, statusLabel } from '../lib/money';

const TABS = [
  { id: 'find', label: 'Find a doctor' },
  { id: 'appointments', label: 'Appointments' },
  { id: 'profile', label: 'Health profile' },
  { id: 'receipts', label: 'Receipts' },
  { id: 'support', label: 'Reports' },
];

const REPORT_CATEGORIES = [
  ['care_quality', 'Care quality'],
  ['payment', 'Payment'],
  ['conduct', 'Conduct'],
  ['privacy', 'Privacy'],
  ['technical', 'Technical'],
  ['other', 'Other'],
];

function StatusBadge({ status }) {
  return <span className={`status-badge status-badge--${status}`}>{statusLabel(status)}</span>;
}

export default function PatientDashboard() {
  const { token, user } = useAuth();
  const isDemo = Boolean(user?.isDemo);
  const [searchParams, setSearchParams] = useSearchParams();

  const [tab, setTab] = useState('find');
  const [dashboard, setDashboard] = useState(null);
  const [doctors, setDoctors] = useState([]);
  const [causes, setCauses] = useState([]);
  const [profile, setProfile] = useState(null);
  const [receipts, setReceipts] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  // Find + booking
  const [query, setQuery] = useState('');
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [currency, setCurrency] = useState('NGN');
  const [isEmergency, setIsEmergency] = useState(false);
  const [includeDonation, setIncludeDonation] = useState(false);
  const [causeId, setCauseId] = useState('');

  // Appointment actions
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [rescheduleSlots, setRescheduleSlots] = useState([]);
  const [rescheduleSlotId, setRescheduleSlotId] = useState('');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [notesTarget, setNotesTarget] = useState(null);
  const [notesText, setNotesText] = useState('');
  const [ratingOn, setRatingOn] = useState('');
  const [ratingValue, setRatingValue] = useState(5);
  const [ratingComment, setRatingComment] = useState('');

  // Profile + support
  const [profileForm, setProfileForm] = useState({
    fullName: '',
    phone: '',
    dateOfBirth: '',
    bloodGroup: '',
    medicalHistory: '',
  });
  const [reportForm, setReportForm] = useState({
    appointmentId: '',
    category: 'care_quality',
    description: '',
  });

  const loadAll = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [dash, docs, causeRows, prof, receiptRows, reportRows] = await Promise.all([
        fetchPatientDashboard(token),
        fetchDoctors({ token, demo: isDemo }),
        fetchCauses(),
        fetchPatientProfile(token),
        fetchPatientReceipts(token),
        fetchMyReports(token),
      ]);
      setDashboard(dash);
      setDoctors(Array.isArray(docs) ? docs : []);
      setCauses(Array.isArray(causeRows) ? causeRows : []);
      setProfile(prof?.profile || null);
      setProfileForm({
        fullName: prof?.profile?.fullName || '',
        phone: prof?.profile?.phone || '',
        dateOfBirth: prof?.profile?.dateOfBirth || '',
        bloodGroup: prof?.profile?.bloodGroup || '',
        medicalHistory: prof?.profile?.medicalHistory || '',
      });
      setReceipts(Array.isArray(receiptRows) ? receiptRows : []);
      setReports(Array.isArray(reportRows) ? reportRows : []);
      if (causeRows?.length) setCauseId((current) => current || causeRows[0].id);
    } catch (err) {
      setError(err?.message || "We couldn't load your dashboard.");
    } finally {
      setLoading(false);
    }
  }, [token, isDemo]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Handle Paystack return (?reference=... or ?trxref=...).
  useEffect(() => {
    const reference = searchParams.get('reference') || searchParams.get('trxref');
    if (!reference || !token) return;
    let active = true;
    (async () => {
      setBusy('verify');
      try {
        const result = await verifyPayment(token, reference);
        if (!active) return;
        setNotice(
          result?.appointment?.status === 'confirmed'
            ? 'Payment confirmed. Your consultation is booked.'
            : 'Payment verified.',
        );
        setTab('appointments');
        await loadAll();
      } catch (err) {
        if (!active) return;
        setError(err?.message || 'We could not verify that payment.');
      } finally {
        if (active) {
          setBusy('');
          const next = new URLSearchParams(searchParams);
          next.delete('reference');
          next.delete('trxref');
          setSearchParams(next, { replace: true });
        }
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const appointments = dashboard?.appointments || [];
  const stats = dashboard?.stats || {};

  const filteredDoctors = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return doctors;
    return doctors.filter((d) =>
      `${d.fullName} ${d.specialty} ${d.bio}`.toLowerCase().includes(q),
    );
  }, [doctors, query]);

  const selectDoctor = async (doctor) => {
    setSelectedDoctor(doctor);
    setSelectedSlotId('');
    setSlots([]);
    setNotice('');
    setSlotsLoading(true);
    try {
      const rows = await fetchDoctorAvailability(doctor.id, { token, demo: isDemo });
      setSlots(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setError(err?.message || 'Could not load availability.');
    } finally {
      setSlotsLoading(false);
    }
  };

  const feePreview = useMemo(() => {
    if (!selectedDoctor || isEmergency) return 0;
    return currency === 'USD'
      ? selectedDoctor.consultationFeeUsdMinor || 0
      : selectedDoctor.consultationFeeNgnMinor || 0;
  }, [selectedDoctor, currency, isEmergency]);
  const donationPreview = includeDonation && !isEmergency ? Math.round(feePreview * 0.02) : 0;

  const bookAppointment = async (event) => {
    event.preventDefault();
    if (!selectedDoctor || !selectedSlotId) {
      setError('Choose a doctor and an availability slot.');
      return;
    }
    if (includeDonation && !isEmergency && !causeId) {
      setError('Choose a donation cause or turn the donation off.');
      return;
    }
    setBusy('book');
    setError('');
    try {
      const result = await createAppointment(token, {
        doctorId: selectedDoctor.id,
        availabilityId: selectedSlotId,
        isEmergency,
        currency,
        includeDonation: isEmergency ? false : includeDonation,
        donationCauseId: !isEmergency && includeDonation ? causeId : null,
      });
      const appt = result?.appointment;
      setNotice(
        appt?.isDemo
          ? 'Demo consultation confirmed. This booking exists only in demo data; no real clinician is contacted and no payment is taken.'
          : appt?.isEmergency
            ? 'Emergency consultation confirmed. Emergency care is always free.'
            : 'Appointment reserved. Complete payment to confirm your consultation.',
      );
      setSelectedSlotId('');
      setSlots((rows) => rows.filter((slot) => slot.id !== selectedSlotId));
      setTab('appointments');
      await loadAll();
      if (appt && appt.status === 'pending_payment') {
        setRescheduleTarget(null);
      }
    } catch (err) {
      setError(err?.message || 'Could not book that slot.');
    } finally {
      setBusy('');
    }
  };

  const payFor = async (appointment) => {
    setBusy(`pay-${appointment.id}`);
    setError('');
    try {
      const result = await initializePayment(token, appointment.id);
      if (result?.free || result?.alreadyPaid) {
        setNotice('No payment is needed for this appointment.');
        await loadAll();
        return;
      }
      if (result?.authorizationUrl) {
        try {
          window.sessionStorage.setItem('soteriaer_pending_payment', result.reference);
        } catch {
          // optional
        }
        window.location.assign(result.authorizationUrl);
      }
    } catch (err) {
      setError(err?.message || 'Payment could not be started.');
    } finally {
      setBusy('');
    }
  };

  const openReschedule = async (appointment) => {
    setRescheduleTarget(appointment);
    setRescheduleSlotId('');
    setRescheduleSlots([]);
    try {
      const rows = await fetchDoctorAvailability(appointment.doctorId, { token, demo: isDemo });
      setRescheduleSlots(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setError(err?.message || 'Could not load slots for rescheduling.');
    }
  };

  const submitReschedule = async () => {
    if (!rescheduleTarget || !rescheduleSlotId) return;
    setBusy('reschedule');
    setError('');
    try {
      await rescheduleAppointment(token, rescheduleTarget.id, rescheduleSlotId);
      setRescheduleTarget(null);
      setNotice('Appointment rescheduled.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not reschedule.');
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
      setNotice('Appointment cancelled. Any payment is refunded in full.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not cancel.');
    } finally {
      setBusy('');
    }
  };

  const viewNotes = async (appointment) => {
    setNotesTarget(appointment);
    setNotesText('');
    try {
      const result = await fetchAppointmentNotes(token, appointment.id);
      setNotesText(result?.notes || '');
    } catch (err) {
      setError(err?.message || 'Could not load notes.');
    }
  };

  const submitRating = async (appointmentId) => {
    setBusy(`rate-${appointmentId}`);
    setError('');
    try {
      await rateAppointment(token, appointmentId, {
        rating: ratingValue,
        comment: ratingComment,
      });
      setRatingOn('');
      setRatingComment('');
      setRatingValue(5);
      setNotice('Thanks for rating your consultation.');
    } catch (err) {
      setError(err?.message || 'Could not save rating.');
    } finally {
      setBusy('');
    }
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy('profile');
    setError('');
    try {
      const payload = { fullName: profileForm.fullName.trim() };
      if (profileForm.phone.trim()) payload.phone = profileForm.phone.trim();
      if (profileForm.dateOfBirth) payload.dateOfBirth = profileForm.dateOfBirth;
      if (profileForm.bloodGroup.trim()) payload.bloodGroup = profileForm.bloodGroup.trim();
      payload.medicalHistory = profileForm.medicalHistory;
      await updatePatientProfile(token, payload);
      setNotice('Health profile saved (medical history is encrypted at rest).');
    } catch (err) {
      setError(err?.message || 'Could not save profile.');
    } finally {
      setBusy('');
    }
  };

  const submitReport = async (event) => {
    event.preventDefault();
    setBusy('report');
    setError('');
    try {
      await createReport(token, {
        appointmentId: reportForm.appointmentId || null,
        category: reportForm.category,
        description: reportForm.description.trim(),
      });
      setReportForm({ appointmentId: '', category: 'care_quality', description: '' });
      setNotice('Report submitted. Our team will review it.');
      setReports(await fetchMyReports(token));
    } catch (err) {
      setError(err?.message || 'Could not submit report.');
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
            <h1>Loading your dashboard…</h1>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-page">
      <AppHeader />
      <main className="container app-main">
        <div className="page-heading">
          <div className="page-heading__main">
            <p className="eyebrow">Patient dashboard</p>
            <h1>Hello {profile?.fullName || user?.fullName || 'there'}</h1>
            <p className="page-heading__lead">
              Find verified doctors, book virtual consultations and manage your
              appointments. Emergency consultations are always free.
            </p>
          </div>
          <div className="page-heading__actions">
            <button
              type="button"
              className="btn btn--outline"
              onClick={loadAll}
              disabled={loading}
            >
              <RefreshCw size={16} aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>

        {isDemo ? (
          <div className="demo-banner" role="status">
            <ShieldAlert size={18} aria-hidden="true" />
            <p>
              <strong>Demo account:</strong> you can only see demo doctors, demo
              hospitals and your own demo bookings. Nothing here is real and no
              payment is taken.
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
        {busy === 'verify' ? (
          <p className="form-success" role="status">
            <LoaderCircle className="spin" size={16} aria-hidden="true" />
            <span>Verifying your payment with Paystack…</span>
          </p>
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
              <Video size={20} />
            </span>
            <div>
              <span className="stat-card__label">Completed</span>
              <strong className="stat-card__value">{stats.completed ?? 0}</strong>
            </div>
          </div>
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--amber" aria-hidden="true">
              <CreditCard size={20} />
            </span>
            <div>
              <span className="stat-card__label">Paid</span>
              <strong className="stat-card__value stat-card__value--sm">
                {formatCurrencyMap(stats.paid)}
              </strong>
            </div>
          </div>
          <div className="stat-card">
            <span className="stat-card__icon stat-card__icon--green" aria-hidden="true">
              <HeartPulse size={20} />
            </span>
            <div>
              <span className="stat-card__label">Donated</span>
              <strong className="stat-card__value stat-card__value--sm">
                {formatCurrencyMap(stats.donations)}
              </strong>
            </div>
          </div>
        </div>

        <nav className="portal-tabs" aria-label="Patient sections">
          {TABS.map((item) => (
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

        {tab === 'find' ? (
          <div className="portal-grid">
            <section className="panel" aria-labelledby="find-doctors-title">
              <div className="panel__head">
                <div>
                  <h2 id="find-doctors-title">
                    {isDemo ? 'Demo doctors' : 'Verified doctors'}
                  </h2>
                  <p>
                    {isDemo
                      ? 'Demo account mode only shows the seeded demo doctor. Not a real clinician.'
                      : 'Only doctors approved by Soteria admins are listed.'}
                  </p>
                </div>
              </div>
              <div className="search-field">
                <Search size={18} aria-hidden="true" />
                <label htmlFor="doctor-search" className="sr-only">
                  Search doctors
                </label>
                <input
                  id="doctor-search"
                  type="search"
                  placeholder="Search name, specialty or keyword"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              {filteredDoctors.length === 0 ? (
                <p className="field-hint">No approved doctors match your search yet.</p>
              ) : (
                <ul className="portal-list">
                  {filteredDoctors.map((doctor) => (
                    <li key={doctor.id} className="portal-card">
                      <div className="portal-card__head">
                        <div>
                          <h3>
                            Dr {doctor.fullName}
                            {doctor.hospitalName ? ` · ${doctor.hospitalName}` : ' · Solo practice'}
                            {doctor.isDemo ? (
                              <span className="tag demo-tag">Demo, not real</span>
                            ) : null}
                          </h3>
                          <p>{doctor.specialty || 'General practice'}</p>
                        </div>
                        <div className="portal-card__aside">
                          <strong>{formatMinor(doctor.consultationFeeNgnMinor, 'NGN')}</strong>
                          <span>{formatMinor(doctor.consultationFeeUsdMinor, 'USD')}</span>
                        </div>
                      </div>
                      {doctor.bio ? <p className="portal-card__body">{doctor.bio}</p> : null}
                      <div className="portal-card__footer">
                        {doctor.averageRating != null ? (
                          <span className="rating-line">
                            <Star size={15} aria-hidden="true" /> {doctor.averageRating} ·{' '}
                            {doctor.ratingCount} ratings
                          </span>
                        ) : (
                          <span className="field-hint">
                            Rating shown after 50 consultations ({doctor.ratingCount || 0}/50)
                          </span>
                        )}
                        <button
                          type="button"
                          className="btn btn--outline btn--sm"
                          onClick={() => selectDoctor(doctor)}
                        >
                          View times
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel" aria-labelledby="booking-title">
              <div className="panel__head">
                <div>
                  <h2 id="booking-title">Book a consultation</h2>
                  <p>
                    {selectedDoctor
                      ? `Dr ${selectedDoctor.fullName}`
                      : 'Choose a doctor to see available times.'}
                  </p>
                </div>
              </div>

              {!selectedDoctor ? (
                <p className="field-hint">
                  Select &ldquo;View times&rdquo; on a doctor to start booking.
                </p>
              ) : (
                <form className="form-stack" onSubmit={bookAppointment} noValidate>
                  {slotsLoading ? (
                    <p className="field-hint">
                      <LoaderCircle className="spin" size={14} aria-hidden="true" /> Loading times…
                    </p>
                  ) : slots.length === 0 ? (
                    <p className="field-hint">No open future slots. Check back soon.</p>
                  ) : (
                    <div className="field">
                      <label htmlFor="booking-slot">Available time</label>
                      <select
                        id="booking-slot"
                        value={selectedSlotId}
                        onChange={(event) => setSelectedSlotId(event.target.value)}
                        disabled={busy === 'book'}
                      >
                        <option value="">Choose a time…</option>
                        {slots.map((slot) => (
                          <option key={slot.id} value={slot.id}>
                            {formatDateTime(slot.startsAt)} – {formatDateTime(slot.endsAt)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="booking-currency">Currency</label>
                      <select
                        id="booking-currency"
                        value={currency}
                        onChange={(event) => setCurrency(event.target.value)}
                        disabled={isEmergency || busy === 'book'}
                      >
                        <option value="NGN">NGN (Naira)</option>
                        <option value="USD">USD (converted)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="booking-emergency">Emergency?</label>
                      <label className="consent-check consent-check--inline">
                        <input
                          id="booking-emergency"
                          type="checkbox"
                          checked={isEmergency}
                          onChange={(event) => {
                            setIsEmergency(event.target.checked);
                            if (event.target.checked) setIncludeDonation(false);
                          }}
                          disabled={busy === 'book'}
                        />
                        <span>Emergency consultations are free</span>
                      </label>
                    </div>
                  </div>

                  {!isEmergency ? (
                    <>
                      <label className="consent-check">
                        <input
                          type="checkbox"
                          checked={includeDonation}
                          onChange={(event) => setIncludeDonation(event.target.checked)}
                          disabled={busy === 'book'}
                        />
                        <span>
                          Add an optional 2% donation on top of the fee to a SoteriaER
                          cause.
                        </span>
                      </label>
                      {includeDonation ? (
                        <div className="field">
                          <label htmlFor="booking-cause">Donation cause</label>
                          <select
                            id="booking-cause"
                            value={causeId}
                            onChange={(event) => setCauseId(event.target.value)}
                            disabled={busy === 'book'}
                          >
                            <option value="">Choose a cause…</option>
                            {causes.map((cause) => (
                              <option key={cause.id} value={cause.id}>
                                {cause.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : null}
                    </>
                  ) : null}

                  <div className="price-breakdown" aria-live="polite">
                    <div>
                      <span>Consultation fee</span>
                      <strong>
                        {isEmergency ? 'Free' : formatMinor(feePreview, currency)}
                      </strong>
                    </div>
                    {!isEmergency ? (
                      <div>
                        <span>Optional donation (2%)</span>
                        <strong>{formatMinor(donationPreview, currency)}</strong>
                      </div>
                    ) : null}
                    <div className="price-breakdown__total">
                      <span>Total to pay</span>
                      <strong>
                        {isEmergency
                          ? 'Free'
                          : formatMinor(feePreview + donationPreview, currency)}
                      </strong>
                    </div>
                    <p className="field-hint">
                      {isDemo
                        ? 'Demo bookings are free, never charged, and never sent to a real doctor or hospital.'
                        : 'Doctor receives the fee minus a 4% Soteria platform fee. If a doctor is hospital-affiliated, the hospital receives 1%. Solo doctors keep the hospital share.'}
                    </p>
                  </div>

                  <button
                    type="submit"
                    className="btn btn--primary btn--large"
                    disabled={busy === 'book' || !selectedSlotId}
                  >
                    {busy === 'book' ? (
                      <LoaderCircle className="spin" size={18} aria-hidden="true" />
                    ) : (
                      <Stethoscope size={18} aria-hidden="true" />
                    )}
                    {isDemo
                      ? 'Confirm demo consultation (free)'
                      : isEmergency
                        ? 'Confirm free emergency consultation'
                        : 'Reserve and continue to payment'}
                  </button>
                </form>
              )}
            </section>
          </div>
        ) : null}

        {tab === 'appointments' ? (
          <section className="panel" aria-labelledby="my-appointments-title">
            <div className="panel__head">
              <div>
                <h2 id="my-appointments-title">Your appointments</h2>
                <p>Pay, reschedule, cancel, join or rate your consultations.</p>
              </div>
            </div>
            {appointments.length === 0 ? (
              <div className="state-panel">
                <span className="state-panel__icon" aria-hidden="true">
                  <CalendarClock size={28} />
                </span>
                <h3>No appointments yet</h3>
                <p>
                  {isDemo
                    ? 'Book the demo doctor to test the demo booking flow.'
                    : 'Find a verified doctor to book your first virtual consultation.'}
                </p>
                <div className="state-panel__actions">
                  <button type="button" className="btn btn--primary" onClick={() => setTab('find')}>
                    Find a doctor
                  </button>
                </div>
              </div>
            ) : (
              <ul className="portal-list">
                {appointments.map((appt) => {
                  const upcoming = ['pending_payment', 'confirmed'].includes(appt.status);
                  return (
                    <li key={appt.id} className="portal-card">
                      <div className="portal-card__head">
                        <div>
                          <h3>
                            Dr {appt.doctorName || 'Doctor'}{' '}
                            {appt.isEmergency ? <span className="tag tag--emergency">Emergency</span> : null}{' '}
                            {appt.isDemo ? <span className="tag demo-tag">Demo, not real</span> : null}
                          </h3>
                          <p>{formatDateTime(appt.startsAt)}</p>
                        </div>
                        <div className="portal-card__aside">
                          <StatusBadge status={appt.status} />
                          <span className="field-hint">{statusLabel(appt.paymentStatus)}</span>
                        </div>
                      </div>
                      <p className="portal-card__body">
                        {appt.isDemo
                          ? 'Demo consultation — no real clinician is contacted and no payment is taken.'
                          : appt.isEmergency
                          ? 'Free emergency consultation — no fee, commission or donation.'
                          : `${formatMinor(appt.feeMinor, appt.currency)} consultation${
                              appt.donationMinor
                                ? ` + ${formatMinor(appt.donationMinor, appt.currency)} donation${
                                    appt.donationCauseName ? ` (${appt.donationCauseName})` : ''
                                  }`
                                : ''
                            } · total ${formatMinor(appt.totalMinor, appt.currency)}`}
                      </p>
                      {appt.videoLink && ['confirmed', 'completed'].includes(appt.status) ? (
                        <p>
                          <a
                            className="btn btn--outline btn--sm"
                            href={appt.videoLink}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Video size={15} aria-hidden="true" /> Join video consultation
                          </a>
                        </p>
                      ) : null}
                      {appt.receiptNumber ? (
                        <p className="field-hint">Receipt {appt.receiptNumber}</p>
                      ) : null}

                      <div className="portal-card__actions">
                        {appt.status === 'pending_payment' && !appt.isEmergency && !appt.isDemo ? (
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            onClick={() => payFor(appt)}
                            disabled={busy === `pay-${appt.id}`}
                          >
                            {busy === `pay-${appt.id}` ? (
                              <LoaderCircle className="spin" size={15} aria-hidden="true" />
                            ) : (
                              <CreditCard size={15} aria-hidden="true" />
                            )}
                            Pay now
                          </button>
                        ) : null}
                        {upcoming ? (
                          <>
                            <button
                              type="button"
                              className="btn btn--outline btn--sm"
                              onClick={() => openReschedule(appt)}
                            >
                              Reschedule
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
                        {appt.status === 'completed' ? (
                          <>
                            <button
                              type="button"
                              className="btn btn--outline btn--sm"
                              onClick={() => viewNotes(appt)}
                            >
                              <FileText size={15} aria-hidden="true" /> Notes
                            </button>
                            <button
                              type="button"
                              className="btn btn--outline btn--sm"
                              onClick={() => {
                                setRatingOn(ratingOn === appt.id ? '' : appt.id);
                                setRatingValue(5);
                                setRatingComment('');
                              }}
                            >
                              <Star size={15} aria-hidden="true" /> Rate
                            </button>
                          </>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => {
                            setTab('support');
                            setReportForm((f) => ({ ...f, appointmentId: appt.id }));
                          }}
                        >
                          Report an issue
                        </button>
                      </div>

                      {ratingOn === appt.id ? (
                        <div className="inline-panel">
                          <div className="field">
                            <label htmlFor={`rating-${appt.id}`}>Rating (1–5)</label>
                            <select
                              id={`rating-${appt.id}`}
                              value={ratingValue}
                              onChange={(event) => setRatingValue(Number(event.target.value))}
                            >
                              {[5, 4, 3, 2, 1].map((n) => (
                                <option key={n} value={n}>
                                  {n} star{n === 1 ? '' : 's'}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor={`rating-comment-${appt.id}`}>Comment (optional)</label>
                            <input
                              id={`rating-comment-${appt.id}`}
                              type="text"
                              value={ratingComment}
                              onChange={(event) => setRatingComment(event.target.value)}
                              maxLength={1000}
                            />
                          </div>
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            onClick={() => submitRating(appt.id)}
                            disabled={busy === `rate-${appt.id}`}
                          >
                            Submit rating
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null}

        {tab === 'profile' ? (
          <section className="panel" aria-labelledby="profile-title">
            <div className="panel__head">
              <div>
                <h2 id="profile-title">Health profile</h2>
                <p>
                  Only you and the doctor you book can view consultation notes. Medical
                  history is encrypted at rest.
                </p>
              </div>
            </div>
            <form className="form-stack" onSubmit={saveProfile} noValidate>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="patient-name">Full name</label>
                  <input
                    id="patient-name"
                    type="text"
                    value={profileForm.fullName}
                    onChange={(event) =>
                      setProfileForm((f) => ({ ...f, fullName: event.target.value }))
                    }
                    disabled={busy === 'profile'}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="patient-phone">Phone</label>
                  <input
                    id="patient-phone"
                    type="tel"
                    value={profileForm.phone}
                    onChange={(event) =>
                      setProfileForm((f) => ({ ...f, phone: event.target.value }))
                    }
                    disabled={busy === 'profile'}
                  />
                </div>
                <div className="field">
                  <label htmlFor="patient-dob">Date of birth</label>
                  <input
                    id="patient-dob"
                    type="date"
                    value={profileForm.dateOfBirth}
                    onChange={(event) =>
                      setProfileForm((f) => ({ ...f, dateOfBirth: event.target.value }))
                    }
                    disabled={busy === 'profile'}
                  />
                </div>
                <div className="field">
                  <label htmlFor="patient-blood">Blood group</label>
                  <input
                    id="patient-blood"
                    type="text"
                    placeholder="e.g. O+"
                    maxLength={5}
                    value={profileForm.bloodGroup}
                    onChange={(event) =>
                      setProfileForm((f) => ({ ...f, bloodGroup: event.target.value }))
                    }
                    disabled={busy === 'profile'}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="patient-history">Medical history</label>
                <textarea
                  id="patient-history"
                  rows={5}
                  placeholder="Allergies, conditions, current medication…"
                  value={profileForm.medicalHistory}
                  onChange={(event) =>
                    setProfileForm((f) => ({ ...f, medicalHistory: event.target.value }))
                  }
                  disabled={busy === 'profile'}
                />
                <span className="field-hint">
                  Encrypted on the server with AES-256-GCM. Shared only with the doctor
                  you book.
                </span>
              </div>
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={busy === 'profile'}
                >
                  {busy === 'profile' ? (
                    <LoaderCircle className="spin" size={16} aria-hidden="true" />
                  ) : null}
                  Save health profile
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {tab === 'receipts' ? (
          <section className="panel" aria-labelledby="receipts-title">
            <div className="panel__head">
              <div>
                <h2 id="receipts-title">Receipts</h2>
                <p>Every paid or refunded consultation with its full price breakdown.</p>
              </div>
            </div>
            {receipts.length === 0 ? (
              <p className="field-hint">No receipts yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Receipt</th>
                      <th>Issued</th>
                      <th>Status</th>
                      <th>Consultation</th>
                      <th>Donation</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {receipts.map((receipt) => (
                      <tr key={receipt.appointmentId}>
                        <td>{receipt.receiptNumber}</td>
                        <td>{formatDateTime(receipt.issuedAt)}</td>
                        <td>
                          <StatusBadge status={receipt.status === 'refunded' ? 'cancelled' : 'completed'} />
                        </td>
                        <td>{formatMinor(receipt.consultationFeeMinor, receipt.currency)}</td>
                        <td>
                          {receipt.donationMinor
                            ? `${formatMinor(receipt.donationMinor, receipt.currency)}${
                                receipt.donationCauseName ? ` · ${receipt.donationCauseName}` : ''
                              }`
                            : '—'}
                        </td>
                        <td>
                          <strong>{formatMinor(receipt.totalMinor, receipt.currency)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}

        {tab === 'support' ? (
          <div className="portal-grid">
            <section className="panel" aria-labelledby="report-form-title">
              <div className="panel__head">
                <div>
                  <h2 id="report-form-title">Report a problem or complaint</h2>
                  <p>Reports go privately to the Soteria platform team.</p>
                </div>
              </div>
              <form className="form-stack" onSubmit={submitReport} noValidate>
                <div className="field">
                  <label htmlFor="report-appointment">Appointment (optional)</label>
                  <select
                    id="report-appointment"
                    value={reportForm.appointmentId}
                    onChange={(event) =>
                      setReportForm((f) => ({ ...f, appointmentId: event.target.value }))
                    }
                  >
                    <option value="">Not about a specific appointment</option>
                    {appointments.map((appt) => (
                      <option key={appt.id} value={appt.id}>
                        {formatDateTime(appt.startsAt)} · Dr {appt.doctorName || 'Doctor'}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="report-category">Category</label>
                  <select
                    id="report-category"
                    value={reportForm.category}
                    onChange={(event) =>
                      setReportForm((f) => ({ ...f, category: event.target.value }))
                    }
                  >
                    {REPORT_CATEGORIES.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="report-description">What happened?</label>
                  <textarea
                    id="report-description"
                    rows={4}
                    minLength={5}
                    maxLength={2000}
                    value={reportForm.description}
                    onChange={(event) =>
                      setReportForm((f) => ({ ...f, description: event.target.value }))
                    }
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={busy === 'report'}
                >
                  {busy === 'report' ? (
                    <LoaderCircle className="spin" size={16} aria-hidden="true" />
                  ) : (
                    <ShieldAlert size={16} aria-hidden="true" />
                  )}
                  Submit report
                </button>
              </form>
            </section>
            <section className="panel" aria-labelledby="my-reports-title">
              <div className="panel__head">
                <div>
                  <h2 id="my-reports-title">Your reports</h2>
                  <p>Track the status of reports you have sent.</p>
                </div>
              </div>
              {reports.length === 0 ? (
                <p className="field-hint">You have not submitted any reports.</p>
              ) : (
                <ul className="portal-list">
                  {reports.map((report) => (
                    <li key={report.id} className="portal-card">
                      <div className="portal-card__head">
                        <h3>{report.category.replace('_', ' ')}</h3>
                        <StatusBadge status={report.status} />
                      </div>
                      <p className="portal-card__body">{report.description}</p>
                      {report.resolutionNote ? (
                        <p className="field-hint">Resolution: {report.resolutionNote}</p>
                      ) : null}
                      <p className="field-hint">{formatDateTime(report.createdAt)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}

        <Modal
          open={Boolean(rescheduleTarget)}
          onClose={() => setRescheduleTarget(null)}
          title="Reschedule appointment"
        >
          <div className="form-stack">
            {rescheduleSlots.length === 0 ? (
              <p className="field-hint">No open slots are available for this doctor.</p>
            ) : (
              <div className="field">
                <label htmlFor="reschedule-slot">New time</label>
                <select
                  id="reschedule-slot"
                  value={rescheduleSlotId}
                  onChange={(event) => setRescheduleSlotId(event.target.value)}
                >
                  <option value="">Choose a time…</option>
                  {rescheduleSlots.map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {formatDateTime(slot.startsAt)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => setRescheduleTarget(null)}
              >
                Keep current time
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={submitReschedule}
                disabled={!rescheduleSlotId || busy === 'reschedule'}
              >
                {busy === 'reschedule' ? (
                  <LoaderCircle className="spin" size={16} aria-hidden="true" />
                ) : null}
                Confirm new time
              </button>
            </div>
          </div>
        </Modal>

        <Modal
          open={Boolean(cancelTarget)}
          onClose={() => setCancelTarget(null)}
          title="Cancel appointment"
        >
          <div className="form-stack">
            <p>
              {cancelTarget?.paymentStatus === 'paid'
                ? 'This appointment was paid. Cancelling refunds the full amount through Paystack.'
                : 'This appointment will be cancelled and the slot released.'}
            </p>
            <div className="field">
              <label htmlFor="cancel-reason">Reason (optional)</label>
              <input
                id="cancel-reason"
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
                Keep appointment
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
                Cancel appointment
              </button>
            </div>
          </div>
        </Modal>

        <Modal
          open={Boolean(notesTarget)}
          onClose={() => setNotesTarget(null)}
          title="Consultation notes"
        >
          <div className="form-stack">
            <p className="field-hint">Private notes written by your doctor.</p>
            <div className="note-box">{notesText || 'No notes were recorded.'}</div>
          </div>
        </Modal>
      </main>
    </div>
  );
}
