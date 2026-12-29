import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  FileText,
  HeartHandshake,
  LoaderCircle,
  Plus,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Stethoscope,
  Trash2,
  XCircle,
} from 'lucide-react';
import AppHeader from '../components/AppHeader';
import { useAuth } from '../context/AuthContext';
import {
  createAdminCause,
  deleteAdminCause,
  downloadCredentialPdf,
  fetchAdminCauses,
  fetchAdminDashboard,
  fetchAdminDoctors,
  fetchAdminReports,
  fetchAuditLog,
  reviewAdminDoctor,
  updateAdminCause,
  updateAdminReport,
} from '../lib/platformApi';
import { formatCurrencyMap, formatDateTime } from '../lib/money';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'doctors', label: 'Doctor verification' },
  { id: 'causes', label: 'Donation causes' },
  { id: 'reports', label: 'Reports' },
  { id: 'audit', label: 'Audit log' },
];

const REPORT_STATUSES = ['open', 'reviewing', 'resolved', 'dismissed'];

function StatusBadge({ status }) {
  return <span className={`status-badge status-badge--${status}`}>{status.replace('_', ' ')}</span>;
}

export default function AdminPlatform() {
  const { token } = useAuth();
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  const [stats, setStats] = useState(null);
  const [doctors, setDoctors] = useState([]);
  const [doctorFilter, setDoctorFilter] = useState('');
  const [rejectingId, setRejectingId] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  const [causes, setCauses] = useState([]);
  const [causeForm, setCauseForm] = useState({ name: '', description: '' });

  const [reports, setReports] = useState([]);
  const [reportDrafts, setReportDrafts] = useState({});

  const [auditLog, setAuditLog] = useState([]);

  const loadAll = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [dash, doctorRows, causeRows, reportRows, auditRows] = await Promise.all([
        fetchAdminDashboard(token),
        fetchAdminDoctors(token, doctorFilter || undefined),
        fetchAdminCauses(token),
        fetchAdminReports(token),
        fetchAuditLog(token),
      ]);
      setStats(dash?.stats || null);
      setDoctors(Array.isArray(doctorRows) ? doctorRows : []);
      setCauses(Array.isArray(causeRows) ? causeRows : []);
      setReports(Array.isArray(reportRows) ? reportRows : []);
      setAuditLog(Array.isArray(auditRows) ? auditRows : []);
      const drafts = {};
      for (const report of reportRows || []) {
        drafts[report.id] = {
          status: report.status,
          resolutionNote: report.resolutionNote || '',
        };
      }
      setReportDrafts(drafts);
    } catch (err) {
      setError(err?.message || "We couldn't load the platform admin data.");
    } finally {
      setLoading(false);
    }
  }, [token, doctorFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const reviewDoctor = async (doctor, status, reason = '') => {
    setBusy(`doctor-${doctor.id}`);
    setError('');
    setNotice('');
    try {
      await reviewAdminDoctor(token, doctor.id, { status, reason });
      setRejectingId('');
      setRejectReason('');
      setNotice(
        status === 'approved'
          ? `Dr ${doctor.fullName} is approved and can now be listed.`
          : `Dr ${doctor.fullName} was rejected.`,
      );
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not update doctor status.');
    } finally {
      setBusy('');
    }
  };

  const downloadCredential = async (doctor) => {
    setBusy(`file-${doctor.id}`);
    setError('');
    try {
      await downloadCredentialPdf(
        token,
        `/api/admin/doctors/${encodeURIComponent(doctor.id)}/credential`,
        doctor.credential?.fileName || `${doctor.fullName || 'doctor'}-credential.pdf`,
      );
    } catch (err) {
      setError(err?.message || 'Could not download credential.');
    } finally {
      setBusy('');
    }
  };

  const addCause = async (event) => {
    event.preventDefault();
    setBusy('cause-add');
    setError('');
    try {
      await createAdminCause(token, {
        name: causeForm.name.trim(),
        description: causeForm.description.trim(),
      });
      setCauseForm({ name: '', description: '' });
      setNotice('Donation cause added.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not add cause.');
    } finally {
      setBusy('');
    }
  };

  const toggleCause = async (cause) => {
    setBusy(`cause-${cause.id}`);
    setError('');
    try {
      await updateAdminCause(token, cause.id, { active: !cause.active });
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not update cause.');
    } finally {
      setBusy('');
    }
  };

  const removeCause = async (cause) => {
    if (!window.confirm(`Delete donation cause "${cause.name}"?`)) return;
    setBusy(`cause-${cause.id}`);
    setError('');
    try {
      await deleteAdminCause(token, cause.id);
      setNotice('Donation cause deleted.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not delete cause.');
    } finally {
      setBusy('');
    }
  };

  const saveReport = async (report) => {
    const draft = reportDrafts[report.id] || { status: report.status, resolutionNote: '' };
    setBusy(`report-${report.id}`);
    setError('');
    try {
      await updateAdminReport(token, report.id, {
        status: draft.status,
        resolutionNote: draft.resolutionNote,
      });
      setNotice('Report updated.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Could not update report.');
    } finally {
      setBusy('');
    }
  };

  const activeCauses = causes.filter((cause) => cause.active).length;

  return (
    <div className="app-page">
      <AppHeader />
      <main className="container app-main">
        <div className="page-heading">
          <div className="page-heading__main">
            <p className="eyebrow">Platform admin</p>
            <h1>Doctors, causes, reports & audit</h1>
            <p className="page-heading__lead">
              Verify doctor credentials, manage donation causes (up to 10 active),
              resolve reports and review the admin audit trail.
            </p>
          </div>
          <div className="page-heading__actions">
            <Link to="/admin" className="btn btn--outline">
              <Building2 size={16} aria-hidden="true" /> Hospital network
            </Link>
            <button type="button" className="btn btn--outline" onClick={loadAll}>
              <RefreshCw size={16} aria-hidden="true" /> Refresh
            </button>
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

        <nav className="portal-tabs" aria-label="Admin sections">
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

        {loading ? (
          <div className="state-panel" role="status">
            <LoaderCircle className="spin" size={28} aria-hidden="true" />
            <h2>Loading platform data…</h2>
          </div>
        ) : null}

        {!loading && tab === 'overview' && stats ? (
          <>
            <div className="stats-grid">
              <div className="stat-card">
                <span className="stat-card__icon stat-card__icon--ink" aria-hidden="true">
                  <Building2 size={20} />
                </span>
                <div>
                  <span className="stat-card__label">Hospitals</span>
                  <strong className="stat-card__value">
                    {stats.hospitals}{' '}
                    <small>({stats.verifiedHospitals} verified)</small>
                  </strong>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-card__icon stat-card__icon--green" aria-hidden="true">
                  <Stethoscope size={20} />
                </span>
                <div>
                  <span className="stat-card__label">Doctors</span>
                  <strong className="stat-card__value">
                    {stats.doctors}{' '}
                    <small>({stats.pendingDoctors} pending)</small>
                  </strong>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-card__icon stat-card__icon--amber" aria-hidden="true">
                  <FileText size={20} />
                </span>
                <div>
                  <span className="stat-card__label">Open reports</span>
                  <strong className="stat-card__value">{stats.openReports}</strong>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-card__icon stat-card__icon--green" aria-hidden="true">
                  <HeartHandshake size={20} />
                </span>
                <div>
                  <span className="stat-card__label">Donations</span>
                  <strong className="stat-card__value stat-card__value--sm">
                    {formatCurrencyMap(stats.donations)}
                  </strong>
                </div>
              </div>
            </div>
            <div className="panel">
              <div className="panel__head">
                <div>
                  <h2>Financial overview</h2>
                  <p>All paid consultations across the platform.</p>
                </div>
              </div>
              <dl className="profile-facts">
                <div>
                  <dt>Appointments</dt>
                  <dd>{stats.appointments}</dd>
                </div>
                <div>
                  <dt>Payments collected</dt>
                  <dd>{formatCurrencyMap(stats.payments)}</dd>
                </div>
                <div>
                  <dt>Platform commissions (4%)</dt>
                  <dd>{formatCurrencyMap(stats.commissions)}</dd>
                </div>
                <div>
                  <dt>Donations</dt>
                  <dd>{formatCurrencyMap(stats.donations)}</dd>
                </div>
                <div>
                  <dt>Active donation causes</dt>
                  <dd>
                    {stats.activeCauses} / 10
                  </dd>
                </div>
                <div>
                  <dt>Doctors approved / rejected</dt>
                  <dd>
                    {stats.approvedDoctors} / {stats.rejectedDoctors}
                  </dd>
                </div>
              </dl>
            </div>
          </>
        ) : null}

        {!loading && tab === 'doctors' ? (
          <section className="panel" aria-labelledby="admin-doctors-title">
            <div className="panel__head">
              <div>
                <h2 id="admin-doctors-title">Doctor verification</h2>
                <p>
                  Review the encrypted credential PDF before approving. Approval is the
                  only way a doctor becomes listed and bookable.
                </p>
              </div>
              <div className="field">
                <label htmlFor="doctor-filter" className="sr-only">
                  Filter by status
                </label>
                <select
                  id="doctor-filter"
                  value={doctorFilter}
                  onChange={(event) => setDoctorFilter(event.target.value)}
                >
                  <option value="">All statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
            </div>
            {doctors.length === 0 ? (
              <p className="field-hint">No doctors match this filter.</p>
            ) : (
              <ul className="portal-list">
                {doctors.map((doctor) => (
                  <li key={doctor.id} className="portal-card">
                    <div className="portal-card__head">
                      <div>
                        <h3>
                          Dr {doctor.fullName || 'Unnamed doctor'}{' '}
                          {doctor.hospitalName ? (
                            <span className="tag">{doctor.hospitalName}</span>
                          ) : (
                            <span className="tag">Solo</span>
                          )}
                        </h3>
                        <p className="field-hint">
                          {doctor.email || 'No email'} · {doctor.specialty || 'No specialty'}
                          {doctor.consultationFeeNgn
                            ? ` · NGN ${doctor.consultationFeeNgn.toLocaleString()}`
                            : ' · No fee set'}
                        </p>
                      </div>
                      <StatusBadge status={doctor.status} />
                    </div>
                    {doctor.rejectionReason ? (
                      <p className="field-hint">Rejection reason: {doctor.rejectionReason}</p>
                    ) : null}
                    {doctor.credential ? (
                      <p className="field-hint">
                        Credential: {doctor.credential.fileName} ·{' '}
                        {Math.round((doctor.credential.sizeBytes || 0) / 1024)} KB ·
                        SHA-256 {String(doctor.credential.sha256 || '').slice(0, 12)}…
                      </p>
                    ) : (
                      <p className="field-hint">No credential PDF uploaded.</p>
                    )}
                    <div className="portal-card__actions">
                      {doctor.credential ? (
                        <button
                          type="button"
                          className="btn btn--outline btn--sm"
                          onClick={() => downloadCredential(doctor)}
                          disabled={busy === `file-${doctor.id}`}
                        >
                          {busy === `file-${doctor.id}` ? (
                            <LoaderCircle className="spin" size={15} aria-hidden="true" />
                          ) : (
                            <Download size={15} aria-hidden="true" />
                          )}
                          Download PDF
                        </button>
                      ) : null}
                      {doctor.status !== 'approved' ? (
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          onClick={() => reviewDoctor(doctor, 'approved')}
                          disabled={busy === `doctor-${doctor.id}` || !doctor.credential}
                        >
                          <ShieldCheck size={15} aria-hidden="true" /> Approve
                        </button>
                      ) : null}
                      {doctor.status !== 'rejected' ? (
                        <button
                          type="button"
                          className="btn btn--danger-ghost btn--sm"
                          onClick={() => {
                            setRejectingId(doctor.id);
                            setRejectReason('');
                          }}
                        >
                          <XCircle size={15} aria-hidden="true" /> Reject
                        </button>
                      ) : null}
                    </div>
                    {rejectingId === doctor.id ? (
                      <div className="inline-panel">
                        <div className="field">
                          <label htmlFor={`reject-${doctor.id}`}>Rejection reason</label>
                          <input
                            id={`reject-${doctor.id}`}
                            type="text"
                            maxLength={500}
                            placeholder="Explain what needs to be corrected"
                            value={rejectReason}
                            onChange={(event) => setRejectReason(event.target.value)}
                          />
                        </div>
                        <div className="portal-card__actions">
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            onClick={() => reviewDoctor(doctor, 'rejected', rejectReason.trim())}
                            disabled={rejectReason.trim().length < 3 || busy === `doctor-${doctor.id}`}
                          >
                            Confirm rejection
                          </button>
                          <button
                            type="button"
                            className="btn btn--outline btn--sm"
                            onClick={() => setRejectingId('')}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {!loading && tab === 'causes' ? (
          <div className="portal-grid">
            <section className="panel" aria-labelledby="cause-add-title">
              <div className="panel__head">
                <div>
                  <h2 id="cause-add-title">Add donation cause</h2>
                  <p>
                    Patients can add an optional 2% donation to any active cause. Limit:{' '}
                    {activeCauses}/10 active.
                  </p>
                </div>
              </div>
              <form className="form-stack" onSubmit={addCause} noValidate>
                <div className="field">
                  <label htmlFor="cause-name">Name</label>
                  <input
                    id="cause-name"
                    type="text"
                    maxLength={100}
                    value={causeForm.name}
                    onChange={(event) =>
                      setCauseForm((f) => ({ ...f, name: event.target.value }))
                    }
                    disabled={busy === 'cause-add'}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="cause-description">Description</label>
                  <textarea
                    id="cause-description"
                    rows={3}
                    maxLength={300}
                    value={causeForm.description}
                    onChange={(event) =>
                      setCauseForm((f) => ({ ...f, description: event.target.value }))
                    }
                    disabled={busy === 'cause-add'}
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={busy === 'cause-add' || activeCauses >= 10}
                >
                  {busy === 'cause-add' ? (
                    <LoaderCircle className="spin" size={16} aria-hidden="true" />
                  ) : (
                    <Plus size={16} aria-hidden="true" />
                  )}
                  Add cause
                </button>
              </form>
            </section>
            <section className="panel" aria-labelledby="cause-list-title">
              <div className="panel__head">
                <div>
                  <h2 id="cause-list-title">Donation causes</h2>
                  <p>Inactive causes are hidden from patient booking.</p>
                </div>
              </div>
              {causes.length === 0 ? (
                <p className="field-hint">No donation causes created yet.</p>
              ) : (
                <ul className="portal-list">
                  {causes.map((cause) => (
                    <li key={cause.id} className="portal-card portal-card--row">
                      <div>
                        <h3>
                          {cause.name}{' '}
                          <span className="tag">{cause.active ? 'Active' : 'Inactive'}</span>
                        </h3>
                        {cause.description ? (
                          <p className="field-hint">{cause.description}</p>
                        ) : null}
                      </div>
                      <div className="portal-card__actions">
                        <button
                          type="button"
                          className="btn btn--outline btn--sm"
                          onClick={() => toggleCause(cause)}
                          disabled={busy === `cause-${cause.id}`}
                        >
                          {cause.active ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          className="btn btn--danger-ghost btn--sm"
                          onClick={() => removeCause(cause)}
                          disabled={busy === `cause-${cause.id}`}
                        >
                          <Trash2 size={14} aria-hidden="true" /> Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}

        {!loading && tab === 'reports' ? (
          <section className="panel" aria-labelledby="admin-reports-title">
            <div className="panel__head">
              <div>
                <h2 id="admin-reports-title">Reports & complaints</h2>
                <p>Update status and leave a resolution note for the reporter.</p>
              </div>
            </div>
            {reports.length === 0 ? (
              <p className="field-hint">No reports submitted yet.</p>
            ) : (
              <ul className="portal-list">
                {reports.map((report) => {
                  const draft = reportDrafts[report.id] || {
                    status: report.status,
                    resolutionNote: report.resolutionNote || '',
                  };
                  return (
                    <li key={report.id} className="portal-card">
                      <div className="portal-card__head">
                        <div>
                          <h3>
                            {report.category.replace('_', ' ')}{' '}
                            <StatusBadge status={report.status} />
                          </h3>
                          <p className="field-hint">
                            {report.reporterName || 'User'} ({report.reporterEmail || 'no email'},{' '}
                            {report.reporterRole || 'unknown role'}) ·{' '}
                            {formatDateTime(report.createdAt)}
                          </p>
                        </div>
                      </div>
                      <p className="portal-card__body">{report.description}</p>
                      <div className="form-grid">
                        <div className="field">
                          <label htmlFor={`report-status-${report.id}`}>Status</label>
                          <select
                            id={`report-status-${report.id}`}
                            value={draft.status}
                            onChange={(event) =>
                              setReportDrafts((d) => ({
                                ...d,
                                [report.id]: { ...draft, status: event.target.value },
                              }))
                            }
                          >
                            {REPORT_STATUSES.map((status) => (
                              <option key={status} value={status}>
                                {status}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor={`report-note-${report.id}`}>Resolution note</label>
                          <input
                            id={`report-note-${report.id}`}
                            type="text"
                            maxLength={2000}
                            value={draft.resolutionNote}
                            onChange={(event) =>
                              setReportDrafts((d) => ({
                                ...d,
                                [report.id]: { ...draft, resolutionNote: event.target.value },
                              }))
                            }
                          />
                        </div>
                      </div>
                      <div className="portal-card__actions">
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          onClick={() => saveReport(report)}
                          disabled={busy === `report-${report.id}`}
                        >
                          {busy === `report-${report.id}` ? (
                            <LoaderCircle className="spin" size={15} aria-hidden="true" />
                          ) : null}
                          Save update
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null}

        {!loading && tab === 'audit' ? (
          <section className="panel" aria-labelledby="audit-title">
            <div className="panel__head">
              <div>
                <h2 id="audit-title">Admin audit log</h2>
                <p>Most recent 250 admin actions, newest first.</p>
              </div>
            </div>
            {auditLog.length === 0 ? (
              <p className="field-hint">No admin actions logged yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Entity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLog.map((entry) => (
                      <tr key={entry.id}>
                        <td>{formatDateTime(entry.createdAt)}</td>
                        <td>{entry.actorEmail || entry.actorUserId || '—'}</td>
                        <td>
                          <strong>{entry.action}</strong>
                        </td>
                        <td>
                          {entry.entityType} {entry.entityId ? `· ${entry.entityId}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}
      </main>
    </div>
  );
}
