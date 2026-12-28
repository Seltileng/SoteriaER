import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BedDouble,
  BellRing,
  CheckCircle2,
  Clock3,
  Droplet,
  Info,
  LoaderCircle,
  RefreshCw,
  ServerCrash,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  Wind,
  X,
} from 'lucide-react';
import AppHeader from '../components/AppHeader';
import DemoBanner from '../components/DemoBanner';
import ToggleSwitch from '../components/ToggleSwitch';
import { useAuth } from '../context/AuthContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  DEMO_MODE,
  REFRESH_INTERVAL_MS,
} from '../lib/config';
import {
  getStaffAlerts,
  getStaffHospital,
  updateStaffHospital,
} from '../lib/api';
import { DEMO_EVENT } from '../lib/demoBackend';
import { DEMO_STORAGE_KEY } from '../lib/demoData';
import { normalizeHospital } from '../lib/hospitals';
import { formatRelativeTime, formatTime } from '../lib/format';

const SEEN_ALERTS_KEY = 'soteriaer_seen_alerts_v1';

const MERGE_KEYS = [
  'name',
  'phone',
  'lat',
  'lng',
  'accepting',
  'beds',
  'oxygen',
  'blood',
  'verified',
  'updatedAt',
  'distanceKm',
  'stale',
];

const CAPABILITY_ROWS = [
  {
    key: 'beds',
    title: 'Beds',
    Icon: BedDouble,
    onLabel: 'Bed available',
    offLabel: 'No bed',
    description: 'A bed is free for a crash victim right now.',
  },
  {
    key: 'oxygen',
    title: 'Oxygen',
    Icon: Wind,
    onLabel: 'Oxygen available',
    offLabel: 'No oxygen',
    description: 'Oxygen supply is available for a crash victim now.',
  },
  {
    key: 'blood',
    title: 'Blood',
    Icon: Droplet,
    onLabel: 'Blood available',
    offLabel: 'No blood',
    description: 'Blood for transfusion is available for a crash victim now.',
  },
];

function mergeStaffHospital(previous, patch, response) {
  const raw =
    response && typeof response === 'object'
      ? response.hospital || response
      : {};
  const merged = { ...previous, ...patch };

  for (const key of MERGE_KEYS) {
    if (raw[key] !== undefined) merged[key] = raw[key];
  }
  if (raw.updated_at !== undefined) merged.updatedAt = raw.updated_at;
  if (raw.distance_km !== undefined) merged.distanceKm = raw.distance_km;

  if (raw.updatedAt === undefined && raw.updated_at === undefined) {
    merged.updatedAt = new Date().toISOString();
  }
  if (typeof raw.stale !== 'boolean') merged.stale = false;

  return normalizeHospital(merged);
}

function statusCopyFor(hospital) {
  if (!hospital.accepting) return 'Not accepting emergencies';
  return hospital.stale ? 'Unconfirmed' : 'Accepting emergencies';
}

function statusClassFor(hospital) {
  if (!hospital.accepting) return 'closed';
  return hospital.stale ? 'unconfirmed' : 'accepting';
}

function readSeenAlerts() {
  try {
    const raw = localStorage.getItem(SEEN_ALERTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

function DashboardSkeleton() {
  return (
    <div className="dashboard-skeleton" role="status" aria-live="polite">
      <span className="sr-only">Loading your hospital dashboard…</span>
      <div aria-hidden="true">
        <span className="skeleton skeleton--eyebrow" />
        <span className="skeleton skeleton--heading" />
        <span className="skeleton skeleton--subtitle" />
      </div>
      <div className="dashboard-grid" aria-hidden="true">
        <div className="dashboard-main">
          <div className="panel">
            <span className="skeleton skeleton--title" />
            <span className="skeleton skeleton--line" />
            <span className="skeleton skeleton--line skeleton--short" />
          </div>
          <div className="panel">
            <span className="skeleton skeleton--title" />
            {[0, 1, 2].map((item) => (
              <div className="skeleton-toggle-row" key={item}>
                <span className="skeleton skeleton--circle" />
                <span className="skeleton skeleton--line" />
                <span className="skeleton skeleton--switch" />
              </div>
            ))}
          </div>
        </div>
        <div className="panel">
          <span className="skeleton skeleton--title" />
          <span className="skeleton skeleton--line" />
          <span className="skeleton skeleton--tile" />
          <span className="skeleton skeleton--tile" />
        </div>
      </div>
    </div>
  );
}

export default function StaffDashboard() {
  const { token, user } = useAuth();
  const online = useOnlineStatus();

  const [hospital, setHospital] = useState(null);
  const [status, setStatus] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [hospitalReloadKey, setHospitalReloadKey] = useState(0);
  const [savingKey, setSavingKey] = useState(null);
  const [notice, setNotice] = useState(null);

  const [alerts, setAlerts] = useState([]);
  const [alertsStatus, setAlertsStatus] = useState('loading');
  const [alertsError, setAlertsError] = useState(null);
  const [alertsRefreshing, setAlertsRefreshing] = useState(false);
  const [alertsReloadKey, setAlertsReloadKey] = useState(0);
  const [seenAlerts, setSeenAlerts] = useState(readSeenAlerts);
  const alertsLoadedRef = useRef(false);

  // Load the hospital linked to this staff account.
  useEffect(() => {
    let active = true;
    setStatus('loading');
    setLoadError('');

    getStaffHospital(token)
      .then((data) => {
        if (!active) return;
        setHospital(data);
        setStatus('success');
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(
          error?.message || "We couldn't load your hospital. Please try again.",
        );
        setStatus('error');
      });

    return () => {
      active = false;
    };
  }, [token, hospitalReloadKey]);

  // Initial alerts load and retry.
  useEffect(() => {
    let active = true;
    if (!alertsLoadedRef.current) setAlertsStatus('loading');

    getStaffAlerts(token)
      .then((list) => {
        if (!active) return;
        setAlerts(list);
        setAlertsError(null);
        setAlertsStatus('success');
        alertsLoadedRef.current = true;
      })
      .catch((error) => {
        if (!active) return;
        setAlertsError(
          error?.message || "We couldn't load incoming alerts. Please try again.",
        );
        if (!alertsLoadedRef.current) setAlertsStatus('error');
      });

    return () => {
      active = false;
    };
  }, [token, alertsReloadKey]);

  const refreshAlerts = useCallback(
    async ({ manual = false } = {}) => {
      if (manual) setAlertsRefreshing(true);
      try {
        const list = await getStaffAlerts(token);
        setAlerts(list);
        setAlertsError(null);
        setAlertsStatus('success');
        alertsLoadedRef.current = true;
      } catch (error) {
        setAlertsError(
          error?.message || "We couldn't check for new alerts. Please try again.",
        );
      } finally {
        if (manual) setAlertsRefreshing(false);
      }
    },
    [token],
  );

  // Poll incoming alerts while visible and online.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        refreshAlerts();
      }
    };
    const interval = window.setInterval(tick, REFRESH_INTERVAL_MS);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    window.addEventListener('online', tick);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', tick);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refreshAlerts]);

  // Sample mode: refresh alerts when another tab sends an alert.
  useEffect(() => {
    if (!DEMO_MODE) return undefined;
    const handleSampleChange = () => refreshAlerts();
    const handleStorage = (event) => {
      if (event.key === DEMO_STORAGE_KEY) refreshAlerts();
    };
    window.addEventListener(DEMO_EVENT, handleSampleChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(DEMO_EVENT, handleSampleChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, [refreshAlerts]);

  useEffect(() => {
    if (!notice || notice.kind !== 'success') return undefined;
    const timer = window.setTimeout(() => setNotice(null), 3800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const controlsDisabled = !online || Boolean(savingKey);

  const handleToggle = async (field) => {
    if (!hospital || savingKey) return;

    const previous = hospital;
    const nextValue = !hospital[field];
    const patch = {
      accepting: hospital.accepting,
      beds: hospital.beds,
      oxygen: hospital.oxygen,
      blood: hospital.blood,
      [field]: nextValue,
    };

    setHospital((current) => ({ ...current, [field]: nextValue }));
    setSavingKey(field);
    setNotice(null);

    try {
      const response = await updateStaffHospital(token, patch);
      setHospital((current) => mergeStaffHospital(current, patch, response));
      const message =
        field === 'accepting'
          ? nextValue
            ? 'Emergency intake is on. The public page now shows you as accepting.'
            : 'Emergency intake is off. The public page now lists you as not accepting.'
          : `${CAPABILITY_ROWS.find((row) => row.key === field)?.title} marked ${
              nextValue ? 'available' : 'unavailable'
            }.`;
      setNotice({ kind: 'success', message });
    } catch (error) {
      setHospital(previous);
      setNotice({
        kind: 'error',
        message:
          error?.message ||
          "That change didn't save. Your previous setting has been restored.",
      });
    } finally {
      setSavingKey(null);
    }
  };

  const handleConfirm = async () => {
    if (!hospital || savingKey) return;

    const patch = {
      accepting: hospital.accepting,
      beds: hospital.beds,
      oxygen: hospital.oxygen,
      blood: hospital.blood,
    };

    setSavingKey('confirm');
    setNotice(null);

    try {
      const response = await updateStaffHospital(token, patch);
      setHospital((current) => mergeStaffHospital(current, patch, response));
      setNotice({
        kind: 'success',
        message: 'Status confirmed. The public page now shows your update as current.',
      });
    } catch (error) {
      setNotice({
        kind: 'error',
        message:
          error?.message ||
          "We couldn't confirm your status. Check your connection and try again.",
      });
    } finally {
      setSavingKey(null);
    }
  };

  const markSeen = (alertId) => {
    setSeenAlerts((previous) => {
      const next = new Set(previous);
      next.add(String(alertId));
      try {
        localStorage.setItem(SEEN_ALERTS_KEY, JSON.stringify([...next].slice(-200)));
      } catch {
        // Local "seen" state is a convenience, not critical.
      }
      return next;
    });
  };

  const refreshAlertsManually = () => {
    if (!online) return;
    if (alertsStatus === 'error') {
      setAlertsReloadKey((value) => value + 1);
    } else {
      refreshAlerts({ manual: true });
    }
  };

  const unseenCount = useMemo(
    () => alerts.filter((alert) => !seenAlerts.has(String(alert.id))).length,
    [alerts, seenAlerts],
  );

  return (
    <div className="app-page">
      <AppHeader />

      {DEMO_MODE ? (
        <div className="container app-banner">
          <DemoBanner>
            Sample dashboard for a fictional staff update. Changes update the sample
            public search and are saved only in this browser.
          </DemoBanner>
        </div>
      ) : null}

      <main className="container app-main">
        {status === 'loading' ? <DashboardSkeleton /> : null}

        {status === 'error' ? (
          <div className="state-panel state-panel--error" role="alert">
            <span className="state-panel__icon" aria-hidden="true">
              <ServerCrash size={28} />
            </span>
            <h1>We couldn&apos;t load your dashboard</h1>
            <p>{loadError}</p>
            <div className="state-panel__actions">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setHospitalReloadKey((value) => value + 1)}
              >
                <RefreshCw size={17} aria-hidden="true" />
                Try again
              </button>
            </div>
          </div>
        ) : null}

        {status === 'success' && hospital ? (
          <>
            <div className="page-heading">
              <div className="page-heading__main">
                <p className="eyebrow">Staff dashboard</p>
                <h1>{hospital.name}</h1>
                <div className="page-heading__meta">
                  <span className={`status-pill status-pill--${statusClassFor(hospital)}`}>
                    <span className="status-pill__dot" aria-hidden="true" />
                    {statusCopyFor(hospital)}
                  </span>
                  {hospital.verified ? (
                    <span className="verified-tag">
                      <BadgeCheck size={15} aria-hidden="true" />
                      Verified listing
                    </span>
                  ) : (
                    <span className="unverified-tag">
                      <ShieldAlert size={15} aria-hidden="true" />
                      Not yet verified
                    </span>
                  )}
                  <span className="page-heading__updated">
                    <Clock3 size={15} aria-hidden="true" />
                    {hospital.stale ? 'Last confirmed' : 'Last updated'}{' '}
                    {formatRelativeTime(hospital.updatedAt)}
                  </span>
                  {hospital.updatedAt ? (
                    <span className="page-heading__time">
                      at {formatTime(hospital.updatedAt)}
                    </span>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                className="btn btn--outline btn--refresh"
                onClick={() => setHospitalReloadKey((value) => value + 1)}
                disabled={savingKey === 'confirm' || Boolean(savingKey)}
              >
                <RefreshCw size={16} aria-hidden="true" />
                Reload
              </button>
            </div>

            {!online ? (
              <div className="freshness-banner" role="status">
                <WifiOff size={18} aria-hidden="true" />
                <p>
                  <strong>You&apos;re offline.</strong> Status changes are paused.
                  Reconnect to update your hospital.
                </p>
              </div>
            ) : null}

            <div className="dashboard-grid">
              <div className="dashboard-main">
                <section
                  className={`panel intake-panel${hospital.accepting ? ' is-open' : ' is-closed'}`}
                  aria-labelledby="intake-title"
                >
                  <div className="intake-panel__copy">
                    <p className="eyebrow">Most important</p>
                    <h2 id="intake-title">Emergency intake</h2>
                    <p className="intake-panel__desc">
                      Can your emergency unit take new road-crash patients right now?
                    </p>
                    <p className="intake-panel__state">
                      <span
                        className={`intake-panel__dot${hospital.accepting ? ' is-on' : ''}`}
                        aria-hidden="true"
                      />
                      {savingKey === 'accepting'
                        ? 'Saving change…'
                        : hospital.accepting
                          ? 'You are accepting emergencies'
                          : 'You are not accepting emergencies'}
                    </p>
                  </div>
                  <ToggleSwitch
                    large
                    checked={hospital.accepting}
                    onChange={() => handleToggle('accepting')}
                    disabled={controlsDisabled}
                    label={`Accepting emergencies: ${hospital.accepting ? 'on' : 'off'}`}
                  />
                </section>

                <section className="panel capacity-panel" aria-labelledby="capacity-title">
                  <div className="panel__head">
                    <div>
                      <h2 id="capacity-title">Capacity right now</h2>
                      <p>
                        Turn on only what is available for a crash victim at this
                        moment.
                      </p>
                    </div>
                  </div>

                  <div className="toggle-list">
                    {CAPABILITY_ROWS.map(({ key, title, Icon, onLabel, offLabel, description }) => {
                      const checked = Boolean(hospital[key]);
                      const saving = savingKey === key;
                      return (
                        <div
                          key={key}
                          className={`toggle-row${checked ? ' is-on' : ''}`}
                        >
                          <span className="toggle-row__icon" aria-hidden="true">
                            <Icon size={22} />
                          </span>
                          <div className="toggle-row__copy">
                            <div className="toggle-row__title">
                              <h3>{title}</h3>
                              <span
                                className={`state-tag${checked ? ' is-on' : ''}${saving ? ' is-saving' : ''}`}
                              >
                                {saving ? 'Saving…' : checked ? onLabel : offLabel}
                              </span>
                            </div>
                            <p>{description}</p>
                          </div>
                          <ToggleSwitch
                            checked={checked}
                            onChange={() => handleToggle(key)}
                            disabled={controlsDisabled}
                            label={`${title}: ${checked ? 'available' : 'unavailable'}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section
                  className={`panel confirm-panel${hospital.stale ? ' is-stale' : ''}`}
                  aria-labelledby="confirm-title"
                >
                  <div className="confirm-panel__copy">
                    <span className="confirm-panel__icon" aria-hidden="true">
                      {hospital.stale ? <ShieldAlert size={24} /> : <ShieldCheck size={24} />}
                    </span>
                    <div>
                      <h2 id="confirm-title">
                        {hospital.stale ? 'Your status is Unconfirmed' : 'Still correct?'}
                      </h2>
                      <p>
                        {hospital.stale
                          ? 'Your last update is old, so the public page marks your hospital Unconfirmed. Confirm it is still accurate.'
                          : 'Re-confirm your status so families know it is up to date. This does not change any toggles.'}
                      </p>
                      <p className="confirm-panel__updated">
                        <Clock3 size={15} aria-hidden="true" />
                        {hospital.stale ? 'Last confirmed' : 'Last updated'}{' '}
                        {formatRelativeTime(hospital.updatedAt)}
                        {hospital.updatedAt ? ` at ${formatTime(hospital.updatedAt)}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary btn--large confirm-panel__button"
                    onClick={handleConfirm}
                    disabled={controlsDisabled}
                  >
                    {savingKey === 'confirm' ? (
                      <LoaderCircle className="spin" size={19} aria-hidden="true" />
                    ) : (
                      <CheckCircle2 size={19} aria-hidden="true" />
                    )}
                    {savingKey === 'confirm' ? 'Confirming…' : 'Confirm still correct'}
                  </button>
                </section>
              </div>

              <aside className="dashboard-aside" aria-label="Incoming alerts">
                <section className="panel alerts-panel" aria-labelledby="alerts-title">
                  <div className="panel__head alerts-panel__head">
                    <div>
                      <h2 id="alerts-title">Incoming alerts</h2>
                      <p>People who may be on the way to you.</p>
                    </div>
                    <div className="alerts-panel__tools">
                      {unseenCount > 0 ? (
                        <span className="alert-count" aria-label={`${unseenCount} new alerts`}>
                          {unseenCount} new
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className="icon-button"
                        onClick={refreshAlertsManually}
                        disabled={alertsRefreshing || !online}
                        aria-label="Refresh incoming alerts"
                      >
                        <RefreshCw
                          className={alertsRefreshing ? 'spin' : ''}
                          size={17}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  </div>

                  <div className="alerts-panel__note">
                    <Info size={16} aria-hidden="true" />
                    <p>
                      An alert is not a confirmed admission or a reserved bed. The
                      patient still needs clinical assessment on arrival.
                    </p>
                  </div>

                  {alertsStatus === 'loading' ? (
                    <div className="alerts-loading" role="status">
                      <LoaderCircle className="spin" size={18} aria-hidden="true" />
                      <span>Checking for incoming alerts…</span>
                    </div>
                  ) : null}

                  {alertsStatus === 'error' ? (
                    <div className="alerts-error" role="alert">
                      <AlertTriangle size={20} aria-hidden="true" />
                      <p>{alertsError || "We couldn't load incoming alerts."}</p>
                      <button
                        type="button"
                        className="btn btn--outline btn--small"
                        onClick={() => setAlertsReloadKey((value) => value + 1)}
                      >
                        Try again
                      </button>
                    </div>
                  ) : null}

                  {alertsStatus === 'success' && alertsError ? (
                    <div className="alerts-warning" role="status">
                      <WifiOff size={16} aria-hidden="true" />
                      <p>Couldn&apos;t check for new alerts. Showing the latest saved list.</p>
                      <button
                        type="button"
                        className="text-button"
                        onClick={refreshAlertsManually}
                        disabled={!online || alertsRefreshing}
                      >
                        Retry
                      </button>
                    </div>
                  ) : null}

                  {alertsStatus === 'success' && alerts.length === 0 ? (
                    <div className="alerts-empty">
                      <span aria-hidden="true">
                        <BellRing size={24} />
                      </span>
                      <h3>No incoming alerts yet</h3>
                      <p>
                        When someone alerts your hospital from the public page, it will
                        appear here.
                      </p>
                    </div>
                  ) : null}

                  {alertsStatus === 'success' && alerts.length > 0 ? (
                    <ul className="alert-list">
                      {alerts.map((alert) => {
                        const isNew = !seenAlerts.has(String(alert.id));
                        return (
                          <li
                            key={alert.id}
                            className={`alert-item${isNew ? ' is-new' : ''}`}
                          >
                            <div className="alert-item__top">
                              <span className="alert-item__time">
                                <Clock3 size={14} aria-hidden="true" />
                                {formatRelativeTime(alert.createdAt)}
                              </span>
                              {isNew ? <span className="new-badge">New</span> : null}
                              {isNew ? (
                                <button
                                  type="button"
                                  className="text-button alert-item__seen"
                                  onClick={() => markSeen(alert.id)}
                                >
                                  Mark as seen
                                </button>
                              ) : (
                                <span className="alert-item__seen-label">Seen</span>
                              )}
                            </div>
                            <p className="alert-item__note">
                              {alert.note?.trim()
                                ? alert.note
                                : 'Road crash victim may be on the way. No extra note was added.'}
                            </p>
                            {alert.patientName ? (
                              <p className="alert-item__patient">
                                Patient: {alert.patientName}
                              </p>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </section>
              </aside>
            </div>
          </>
        ) : null}
      </main>

      {notice ? (
        <div
          className={`toast toast--${notice.kind}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          <span className="toast__icon" aria-hidden="true">
            {notice.kind === 'error' ? (
              <AlertTriangle size={19} />
            ) : (
              <CheckCircle2 size={19} />
            )}
          </span>
          <p>{notice.message}</p>
          <button
            type="button"
            className="toast__close"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <span className="sr-only" aria-live="polite">
        {user?.email ? `Signed in as ${user.email}` : ''}
      </span>
    </div>
  );
}
