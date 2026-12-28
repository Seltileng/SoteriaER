import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BedDouble,
  Building2,
  CheckCircle2,
  Clock3,
  Droplet,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  ServerCrash,
  ShieldAlert,
  Trash2,
  WifiOff,
  Wind,
  X,
} from 'lucide-react';
import AppHeader from '../components/AppHeader';
import DemoBanner from '../components/DemoBanner';
import Modal from '../components/Modal';
import AddHospitalModal from '../components/AddHospitalModal';
import { useAuth } from '../context/AuthContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { DEMO_MODE } from '../lib/config';
import {
  deleteAdminHospital,
  fetchAdminHospitals,
  updateAdminHospital,
} from '../lib/api';
import {
  availabilityOf,
  normalizeHospital,
} from '../lib/hospitals';
import { formatRelativeTime } from '../lib/format';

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

function mergeAdminHospital(previous, patch, response) {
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

  return normalizeHospital(merged);
}

function sortByName(list) {
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}

function AdminSkeleton() {
  return (
    <div className="admin-skeleton" role="status" aria-live="polite">
      <span className="sr-only">Loading hospitals…</span>
      <div className="stats-grid" aria-hidden="true">
        {[0, 1, 2, 3].map((item) => (
          <div className="stat-card" key={item}>
            <span className="skeleton skeleton--stat-icon" />
            <div>
              <span className="skeleton skeleton--line skeleton--short" />
              <span className="skeleton skeleton--stat-value" />
            </div>
          </div>
        ))}
      </div>
      <div className="panel admin-panel" aria-hidden="true">
        <div className="admin-toolbar">
          <span className="skeleton skeleton--search" />
          <span className="skeleton skeleton--line skeleton--short" />
        </div>
        {[0, 1, 2, 3].map((item) => (
          <div className="admin-row" key={item}>
            <div>
              <span className="skeleton skeleton--title" />
              <span className="skeleton skeleton--line skeleton--short" />
            </div>
            <div>
              <span className="skeleton skeleton--pill" />
              <span className="skeleton skeleton--line" />
            </div>
            <span className="skeleton skeleton--button" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Admin() {
  const { token } = useAuth();
  const online = useOnlineStatus();

  const [hospitals, setHospitals] = useState([]);
  const [status, setStatus] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [rowBusyId, setRowBusyId] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setLoadError('');

    fetchAdminHospitals()
      .then((list) => {
        if (!active) return;
        setHospitals(sortByName(list));
        setStatus('success');
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(
          error?.message || "We couldn't load the hospital list. Please try again.",
        );
        setStatus('error');
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!notice || notice.kind !== 'success') return undefined;
    const timer = window.setTimeout(() => setNotice(null), 3800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const stats = useMemo(
    () => ({
      total: hospitals.length,
      verified: hospitals.filter((hospital) => hospital.verified).length,
      accepting: hospitals.filter(
        (hospital) => hospital.accepting && !hospital.stale,
      ).length,
      needsReview: hospitals.filter(
        (hospital) => !hospital.verified || hospital.stale,
      ).length,
    }),
    [hospitals],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const ordered = sortByName(hospitals);
    if (!query) return ordered;
    return ordered.filter(
      (hospital) =>
        hospital.name.toLowerCase().includes(query) ||
        hospital.phone.toLowerCase().includes(query),
    );
  }, [hospitals, search]);

  const busy = deleting || Boolean(rowBusyId);

  const handleToggleVerified = async (hospital) => {
    if (busy || !online) return;
    const nextVerified = !hospital.verified;
    setRowBusyId(hospital.id);
    setNotice(null);

    try {
      const response = await updateAdminHospital(token, hospital.id, {
        verified: nextVerified,
      });
      setHospitals((previous) =>
        sortByName(
          previous.map((item) =>
            item.id === hospital.id
              ? mergeAdminHospital(item, { verified: nextVerified }, response)
              : item,
          ),
        ),
      );
      setNotice({
        kind: 'success',
        message: nextVerified
          ? `${hospital.name} is now verified.`
          : `Verification removed from ${hospital.name}.`,
      });
    } catch (error) {
      setNotice({
        kind: 'error',
        message:
          error?.message ||
          "That verification change didn't save. Your list has not been changed.",
      });
    } finally {
      setRowBusyId(null);
    }
  };

  const openDelete = (hospital) => {
    setDeleteError('');
    setDeleteTarget(hospital);
  };

  const closeDelete = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteError('');
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError('');

    try {
      await deleteAdminHospital(token, deleteTarget.id);
      const removedName = deleteTarget.name;
      setHospitals((previous) =>
        previous.filter((hospital) => hospital.id !== deleteTarget.id),
      );
      setDeleteTarget(null);
      setNotice({ kind: 'success', message: `${removedName} was removed.` });
    } catch (error) {
      setDeleteError(
        error?.message ||
          "That hospital couldn't be removed. Nothing has changed — try again.",
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleCreated = (created) => {
    if (created) {
      setHospitals((previous) => sortByName([...previous, created]));
      setNotice({
        kind: 'success',
        message: `${created.name} was added${created.verified ? ' and is verified' : ''}.`,
      });
    } else {
      setReloadKey((value) => value + 1);
      setNotice({ kind: 'success', message: 'Hospital was added.' });
    }
  };

  return (
    <div className="app-page">
      <AppHeader />

      {DEMO_MODE ? (
        <div className="container app-banner">
          <DemoBanner>
            Sample hospital network. Hospitals you add, verify or remove here exist
            only in this browser&apos;s sample data.
          </DemoBanner>
        </div>
      ) : null}

      <main className="container app-main">
        <div className="page-heading">
          <div className="page-heading__main">
            <p className="eyebrow">Admin</p>
            <h1>Hospital network</h1>
            <p className="page-heading__lead">
              Add hospitals, check their details, and remove listings that should no
              longer appear in public search.
            </p>
          </div>
          <div className="page-heading__actions">
            <button
              type="button"
              className="btn btn--outline"
              onClick={() => setReloadKey((value) => value + 1)}
              disabled={status === 'loading'}
            >
              <RefreshCw
                className={status === 'loading' ? 'spin' : ''}
                size={16}
                aria-hidden="true"
              />
              Reload
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setAddOpen(true)}
              disabled={!online}
              title={!online ? 'Reconnect to add a hospital' : undefined}
            >
              <Plus size={18} aria-hidden="true" />
              Add hospital
            </button>
          </div>
        </div>

        {!online ? (
          <div className="freshness-banner" role="status">
            <WifiOff size={18} aria-hidden="true" />
            <p>
              <strong>You&apos;re offline.</strong> Adding, verifying and removing
              hospitals is paused until you reconnect.
            </p>
          </div>
        ) : null}

        {status === 'loading' ? <AdminSkeleton /> : null}

        {status === 'error' ? (
          <div className="state-panel state-panel--error" role="alert">
            <span className="state-panel__icon" aria-hidden="true">
              <ServerCrash size={28} />
            </span>
            <h2>We couldn&apos;t load the hospital network</h2>
            <p>{loadError}</p>
            <div className="state-panel__actions">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setReloadKey((value) => value + 1)}
              >
                <RefreshCw size={17} aria-hidden="true" />
                Try again
              </button>
            </div>
          </div>
        ) : null}

        {status === 'success' ? (
          <>
            <div className="stats-grid">
              <div className="stat-card">
                <span className="stat-card__icon stat-card__icon--ink" aria-hidden="true">
                  <Building2 size={20} />
                </span>
                <div>
                  <span className="stat-card__label">Total hospitals</span>
                  <strong className="stat-card__value">{stats.total}</strong>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-card__icon stat-card__icon--green" aria-hidden="true">
                  <BadgeCheck size={20} />
                </span>
                <div>
                  <span className="stat-card__label">Verified listings</span>
                  <strong className="stat-card__value">{stats.verified}</strong>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-card__icon stat-card__icon--green" aria-hidden="true">
                  <CheckCircle2 size={20} />
                </span>
                <div>
                  <span className="stat-card__label">Accepting now</span>
                  <strong className="stat-card__value">{stats.accepting}</strong>
                </div>
              </div>
              <div className="stat-card">
                <span
                  className={`stat-card__icon ${stats.needsReview > 0 ? 'stat-card__icon--amber' : 'stat-card__icon--ink'}`}
                  aria-hidden="true"
                >
                  <ShieldAlert size={20} />
                </span>
                <div>
                  <span className="stat-card__label">Needs review</span>
                  <strong className="stat-card__value">{stats.needsReview}</strong>
                </div>
              </div>
            </div>
            <p className="stats-note">
              &ldquo;Needs review&rdquo; counts unverified listings and hospitals whose
              status update is stale.
            </p>

            {hospitals.length === 0 ? (
              <div className="state-panel">
                <span className="state-panel__icon" aria-hidden="true">
                  <Building2 size={28} />
                </span>
                <h2>No hospitals in the network yet</h2>
                <p>
                  Add the first hospital so people can find emergency care near them.
                </p>
                <div className="state-panel__actions">
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => setAddOpen(true)}
                    disabled={!online}
                  >
                    <Plus size={18} aria-hidden="true" />
                    Add hospital
                  </button>
                </div>
              </div>
            ) : (
              <section className="panel admin-panel" aria-labelledby="admin-list-title">
                <div className="admin-toolbar">
                  <div className="search-field">
                    <Search size={18} aria-hidden="true" />
                    <label htmlFor="admin-search" className="sr-only">
                      Search hospitals
                    </label>
                    <input
                      id="admin-search"
                      type="search"
                      placeholder="Search by name or phone"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      autoComplete="off"
                    />
                    {search ? (
                      <button
                        type="button"
                        className="search-field__clear"
                        onClick={() => setSearch('')}
                        aria-label="Clear search"
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                  <p className="admin-toolbar__count" aria-live="polite">
                    Showing <strong>{filtered.length}</strong> of {hospitals.length}
                  </p>
                </div>

                <h2 id="admin-list-title" className="sr-only">
                  Hospitals
                </h2>

                {filtered.length === 0 ? (
                  <div className="admin-search-empty">
                    <span aria-hidden="true">
                      <Search size={24} />
                    </span>
                    <h3>No hospitals match &ldquo;{search.trim()}&rdquo;</h3>
                    <p>Try a different name or phone number.</p>
                    <button
                      type="button"
                      className="btn btn--outline btn--small"
                      onClick={() => setSearch('')}
                    >
                      Clear search
                    </button>
                  </div>
                ) : (
                  <ul className="admin-list">
                    {filtered.map((hospital) => {
                      const availability = availabilityOf(hospital);
                      const rowBusy = rowBusyId === hospital.id;
                      return (
                        <li className="admin-row" key={hospital.id} aria-busy={rowBusy}>
                          <div className="admin-row__main">
                            <div className="admin-row__title">
                              <h3>{hospital.name}</h3>
                              {hospital.verified ? (
                                <span className="verified-tag">
                                  <BadgeCheck size={14} aria-hidden="true" />
                                  Verified
                                </span>
                              ) : (
                                <span className="unverified-tag">
                                  <ShieldAlert size={14} aria-hidden="true" />
                                  Unverified
                                </span>
                              )}
                              {DEMO_MODE ? (
                                <span className="sample-chip">Sample data</span>
                              ) : null}
                            </div>
                            <p className="admin-row__contact">
                              {hospital.phone ? (
                                <span>{hospital.phone}</span>
                              ) : (
                                <span>No phone number</span>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>
                                {Number.isFinite(hospital.lat) && Number.isFinite(hospital.lng)
                                  ? `${hospital.lat.toFixed(4)}, ${hospital.lng.toFixed(4)}`
                                  : 'No coordinates'}
                              </span>
                            </p>
                          </div>

                          <div className="admin-row__status">
                            <div className="admin-row__status-top">
                              <span
                                className={`status-pill status-pill--${availability}`}
                              >
                                <span className="status-pill__dot" aria-hidden="true" />
                                {availability === 'accepting'
                                  ? 'Accepting emergencies'
                                  : availability === 'unconfirmed'
                                    ? 'Unconfirmed'
                                    : 'Not accepting'}
                              </span>
                              <span
                                className={`admin-row__updated${hospital.stale ? ' is-stale' : ''}`}
                              >
                                <Clock3 size={14} aria-hidden="true" />
                                {hospital.stale ? 'Last confirmed' : 'Updated'}{' '}
                                {formatRelativeTime(hospital.updatedAt)}
                              </span>
                            </div>
                            <div
                              className="admin-row__caps"
                              aria-label="Reported capacity"
                            >
                              <span className={`cap-mini${hospital.beds ? ' is-on' : ''}`}>
                                <BedDouble size={14} aria-hidden="true" />
                                Beds <b>{hospital.beds ? 'Yes' : 'No'}</b>
                              </span>
                              <span className={`cap-mini${hospital.oxygen ? ' is-on' : ''}`}>
                                <Wind size={14} aria-hidden="true" />
                                Oxygen <b>{hospital.oxygen ? 'Yes' : 'No'}</b>
                              </span>
                              <span className={`cap-mini${hospital.blood ? ' is-on' : ''}`}>
                                <Droplet size={14} aria-hidden="true" />
                                Blood <b>{hospital.blood ? 'Yes' : 'No'}</b>
                              </span>
                            </div>
                          </div>

                          <div className="admin-row__actions">
                            <button
                              type="button"
                              className={`btn btn--small ${hospital.verified ? 'btn--outline' : 'btn--verify'}`}
                              onClick={() => handleToggleVerified(hospital)}
                              disabled={busy || !online}
                            >
                              {rowBusy ? (
                                <LoaderCircle className="spin" size={15} aria-hidden="true" />
                              ) : hospital.verified ? (
                                <ShieldAlert size={15} aria-hidden="true" />
                              ) : (
                                <BadgeCheck size={15} aria-hidden="true" />
                              )}
                              {rowBusy
                                ? 'Saving…'
                                : hospital.verified
                                  ? 'Unverify'
                                  : 'Verify'}
                            </button>
                            <button
                              type="button"
                              className="btn btn--small btn--danger-ghost"
                              onClick={() => openDelete(hospital)}
                              disabled={busy || !online}
                            >
                              <Trash2 size={15} aria-hidden="true" />
                              Remove
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}
          </>
        ) : null}
      </main>

      <AddHospitalModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={handleCreated}
        token={token}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={closeDelete}
        title="Remove hospital?"
        size="sm"
        dismissible={!deleting}
      >
        <div className="confirm-dialog">
          <span className="confirm-dialog__icon" aria-hidden="true">
            <Trash2 size={24} />
          </span>
          <p className="confirm-dialog__lead">
            Remove <strong>{deleteTarget?.name}</strong> from SoteriaER?
          </p>
          <p>
            It will disappear from the public search. People looking for emergency
            care will no longer see this hospital. This cannot be undone.
          </p>

          {deleteError ? (
            <p className="form-error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{deleteError}</span>
            </p>
          ) : null}

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={closeDelete}
              disabled={deleting}
              data-autofocus
            >
              Keep hospital
            </button>
            <button
              type="button"
              className="btn btn--danger-solid"
              onClick={handleDelete}
              disabled={deleting || !online}
            >
              {deleting ? (
                <LoaderCircle className="spin" size={17} aria-hidden="true" />
              ) : (
                <Trash2 size={17} aria-hidden="true" />
              )}
              {deleting ? 'Removing…' : 'Remove hospital'}
            </button>
          </div>
        </div>
      </Modal>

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
    </div>
  );
}
