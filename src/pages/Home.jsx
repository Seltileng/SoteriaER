import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BedDouble,
  ChevronDown,
  Clock3,
  Info,
  List,
  LoaderCircle,
  LocateFixed,
  Lock,
  Map as MapIcon,
  MapPin,
  PhoneCall,
  Radio,
  RefreshCw,
  ServerCrash,
  ShieldCheck,
  Siren,
  WifiOff,
  X,
} from 'lucide-react';
import SiteHeader from '../components/SiteHeader';
import Logo from '../components/Logo';
import DemoBanner from '../components/DemoBanner';
import HospitalCard from '../components/HospitalCard';
import AlertModal from '../components/AlertModal';
import {
  HospitalListSkeleton,
  MapSkeleton,
} from '../components/LoadingStates';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  DEMO_MODE,
  REFRESH_INTERVAL_MS,
} from '../lib/config';
import { ALL_AREAS, AREA_GROUPS, DEMO_STORAGE_KEY } from '../lib/demoData';
import { DEMO_EVENT } from '../lib/demoBackend';
import { fetchHospitals } from '../lib/api';
import { haversineKm } from '../lib/geo';
import { rankHospitals, summarizeHospitals } from '../lib/hospitals';
import { formatRelativeTime } from '../lib/format';

const HospitalMap = lazy(() => import('../components/HospitalMap'));

const CACHE_KEY = 'soteriaer_hospital_cache_v1';
const ALERTED_KEY = 'soteriaer_alerted_hospitals_v1';
const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000;

function cacheKeyFor(query) {
  return `${DEMO_MODE ? 'sample' : 'live'}:${query.lat.toFixed(5)}:${query.lng.toFixed(5)}`;
}

function readCache(query) {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const store = JSON.parse(raw);
    const entry = store?.[cacheKeyFor(query)];
    if (!entry || !Array.isArray(entry.hospitals)) return null;
    const savedMs = new Date(entry.savedAt).getTime();
    if (!Number.isFinite(savedMs) || Date.now() - savedMs > MAX_CACHE_AGE_MS) return null;
    return entry;
  } catch {
    return null;
  }
}

function writeCache(query, hospitals) {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    let store = raw ? JSON.parse(raw) : {};
    if (!store || typeof store !== 'object' || Array.isArray(store)) store = {};
    store[cacheKeyFor(query)] = {
      hospitals,
      savedAt: new Date().toISOString(),
      label: query.label,
    };

    const keys = Object.keys(store);
    if (keys.length > 12) {
      keys
        .sort(
          (a, b) =>
            new Date(store[a]?.savedAt || 0).getTime() -
            new Date(store[b]?.savedAt || 0).getTime(),
        )
        .slice(0, keys.length - 12)
        .forEach((key) => delete store[key]);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(store));
  } catch {
    // A full or disabled localStorage should never block live results.
  }
}

function cachedHospitalsFor(entry) {
  const savedMs = new Date(entry.savedAt).getTime();
  const olderThanAPoll = !Number.isFinite(savedMs) || Date.now() - savedMs > 60_000;
  return entry.hospitals.map((hospital) =>
    olderThanAPoll ? { ...hospital, stale: true } : hospital,
  );
}

function readAlertedIds() {
  try {
    const raw = sessionStorage.getItem(ALERTED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

function scrollBehavior() {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}

function topSnapshot(hospital) {
  if (!hospital) return null;
  return {
    id: hospital.id,
    name: hospital.name,
    accepting: hospital.accepting,
    stale: hospital.stale,
  };
}

function locationTextFor(query) {
  return query.source === 'geo' ? 'your current location' : query.label;
}

function SafetyCard({ number, Icon, title, children }) {
  return (
    <article className="safety-card">
      <div className="safety-card__top">
        <span className="safety-card__icon" aria-hidden="true">
          <Icon size={21} />
        </span>
        <span className="safety-card__number">{number}</span>
      </div>
      <h3>{title}</h3>
      <p>{children}</p>
    </article>
  );
}

export default function Home() {
  const online = useOnlineStatus();
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  const [query, setQuery] = useState(null);
  const [areaId, setAreaId] = useState('');
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');

  const [status, setStatus] = useState('idle');
  const [hospitals, setHospitals] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [meta, setMeta] = useState({
    lastUpdated: null,
    fromCache: false,
    cacheSavedAt: null,
    refreshError: null,
    refreshing: false,
  });

  const [topChange, setTopChange] = useState(null);
  const [alertTarget, setAlertTarget] = useState(null);
  const [alertedIds, setAlertedIds] = useState(readAlertedIds);
  const [view, setView] = useState('list');

  const resultsRef = useRef(null);
  const requestSeqRef = useRef(0);
  const abortRef = useRef(null);
  const topRef = useRef(null);

  const ranked = useMemo(() => rankHospitals(hospitals), [hospitals]);
  const summary = useMemo(() => summarizeHospitals(ranked), [ranked]);
  const topRecommended = useMemo(
    () => ranked.find((hospital) => hospital.accepting) || null,
    [ranked],
  );

  const loadHospitals = useCallback(async (activeQuery, mode = 'initial') => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (mode === 'initial') {
      topRef.current = null;
      setTopChange(null);
      setStatus('loading');
      setLoadError(null);
      setHospitals([]);
      setMeta({
        lastUpdated: null,
        fromCache: false,
        cacheSavedAt: null,
        refreshError: null,
        refreshing: false,
      });
    } else {
      setMeta((previous) => ({ ...previous, refreshing: true }));
    }

    try {
      const list = await fetchHospitals({
        lat: activeQuery.lat,
        lng: activeQuery.lng,
        signal: controller.signal,
      });
      if (seq !== requestSeqRef.current) return;

      const withDistances = list.map((hospital) => {
        if (Number.isFinite(hospital.distanceKm)) return hospital;
        const distance = haversineKm(
          activeQuery.lat,
          activeQuery.lng,
          hospital.lat,
          hospital.lng,
        );
        return {
          ...hospital,
          distanceKm: distance != null ? Math.round(distance * 100) / 100 : null,
        };
      });

      const rankedNow = rankHospitals(withDistances);
      const previousTop = topRef.current;

      if (previousTop?.accepting) {
        const updatedPrevious = withDistances.find(
          (hospital) => hospital.id === previousTop.id,
        );
        if (!updatedPrevious || !updatedPrevious.accepting) {
          const next = rankedNow.find((hospital) => hospital.accepting) || null;
          setTopChange({
            kind: updatedPrevious ? 'stopped' : 'removed',
            oldName: previousTop.name,
            next: next
              ? { id: next.id, name: next.name, stale: next.stale }
              : null,
          });
        }
      }

      topRef.current = topSnapshot(rankedNow[0]);
      writeCache(activeQuery, withDistances);
      setHospitals(withDistances);
      setStatus('success');
      setLoadError(null);
      setMeta({
        lastUpdated: Date.now(),
        fromCache: false,
        cacheSavedAt: null,
        refreshError: null,
        refreshing: false,
      });
    } catch (error) {
      if (error?.name === 'AbortError' || seq !== requestSeqRef.current) return;
      const message =
        error?.message ||
        "Can't reach the hospital service. Check your connection and try again.";

      if (mode === 'initial') {
        const cached = readCache(activeQuery);
        if (cached) {
          const cachedList = cachedHospitalsFor(cached);
          topRef.current = topSnapshot(rankHospitals(cachedList)[0]);
          setHospitals(cachedList);
          setStatus('success');
          setLoadError(null);
          setMeta({
            lastUpdated: new Date(cached.savedAt).getTime(),
            fromCache: true,
            cacheSavedAt: cached.savedAt,
            refreshError: message,
            refreshing: false,
          });
        } else {
          setStatus('error');
          setLoadError(message);
          setMeta((previous) => ({ ...previous, refreshing: false }));
        }
      } else {
        setMeta((previous) => ({
          ...previous,
          refreshing: false,
          refreshError: message,
        }));
      }
    }
  }, []);

  // Initial load whenever the chosen location changes.
  useEffect(() => {
    if (!query) return undefined;
    loadHospitals(query, 'initial');
    return () => {
      requestSeqRef.current += 1;
      abortRef.current?.abort();
    };
  }, [query, loadHospitals]);

  // Refresh every 15 seconds while the tab is visible and online.
  useEffect(() => {
    if (!query) return undefined;

    const refreshIfPossible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        loadHospitals(query, 'refresh');
      }
    };

    const interval = window.setInterval(refreshIfPossible, REFRESH_INTERVAL_MS);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshIfPossible();
    };
    window.addEventListener('online', refreshIfPossible);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', refreshIfPossible);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [query, loadHospitals]);

  // Sample mode: react immediately when a staff or admin tab changes sample data.
  useEffect(() => {
    if (!query || !DEMO_MODE) return undefined;

    const refreshFromSample = () => loadHospitals(query, 'refresh');
    const handleStorage = (event) => {
      if (event.key === DEMO_STORAGE_KEY) refreshFromSample();
    };

    window.addEventListener(DEMO_EVENT, refreshFromSample);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(DEMO_EVENT, refreshFromSample);
      window.removeEventListener('storage', handleStorage);
    };
  }, [query, loadHospitals]);

  // On phones, bring the freshly loaded results into view without losing context.
  useEffect(() => {
    if (!query) return undefined;
    if (!window.matchMedia('(max-width: 899px)').matches) return undefined;

    const timer = window.setTimeout(() => {
      resultsRef.current?.scrollIntoView({
        behavior: scrollBehavior(),
        block: 'start',
      });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [query]);

  const locateMe = () => {
    setGeoError('');
    if (!('geolocation' in navigator)) {
      setGeoError('Location is not available on this device. Choose your area below.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        setAreaId('');
        setQuery({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          label: 'Current location',
          source: 'geo',
        });
      },
      (error) => {
        setLocating(false);
        const messages = {
          1: 'Location access is blocked. Choose your area below instead.',
          2: 'We could not get your location. Choose your area below instead.',
          3: 'Location took too long. Try again or choose your area below.',
        };
        setGeoError(messages[error.code] || 'We could not get your location. Choose your area below.');
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 },
    );
  };

  const handleAreaChange = (event) => {
    const nextAreaId = event.target.value;
    setAreaId(nextAreaId);
    setGeoError('');
    const area = ALL_AREAS.find((item) => item.id === nextAreaId);
    if (area) {
      setQuery({
        lat: area.lat,
        lng: area.lng,
        label: area.label,
        source: 'area',
      });
    }
  };

  const handleManualRefresh = () => {
    if (query) loadHospitals(query, 'refresh');
  };

  const handleAlertSent = useCallback((hospitalId) => {
    setAlertedIds((previous) => {
      const next = new Set(previous);
      next.add(String(hospitalId));
      try {
        sessionStorage.setItem(ALERTED_KEY, JSON.stringify([...next]));
      } catch {
        // The in-memory state still prevents accidental duplicate alerts this session.
      }
      return next;
    });
  }, []);

  const focusHospital = useCallback((hospitalId) => {
    setView('list');
    window.setTimeout(() => {
      const element = document.getElementById(`hospital-option-${hospitalId}`);
      if (!element) return;
      element.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      element.focus({ preventScroll: true });
    }, 80);
  }, []);

  const handleMapSelect = useCallback(
    (hospitalId) => {
      focusHospital(hospitalId);
    },
    [focusHospital],
  );

  const handleViewNext = () => {
    if (!topChange?.next) return;
    const nextId = topChange.next.id;
    setTopChange(null);
    focusHospital(nextId);
  };

  const scrollToLocator = () => {
    document
      .getElementById('locator-card')
      ?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
    window.setTimeout(() => {
      document.getElementById('area-select')?.focus({ preventScroll: true });
    }, 320);
  };

  const showMap = isDesktop || view === 'map';
  const hasResults = status === 'success' && ranked.length > 0;
  const showViewToggle =
    Boolean(query) && (status === 'loading' || hasResults);
  const locationText = query ? locationTextFor(query) : '';

  const connectionProblem =
    status === 'success' && (!online || Boolean(meta.refreshError));
  const lastCheckedLabel = meta.fromCache
    ? `Saved ${formatRelativeTime(meta.cacheSavedAt)}`
    : `Checked ${formatRelativeTime(meta.lastUpdated)}`;

  return (
    <div className="home-page">
      <section className="hero">
        <div className="hero__grid-lines" aria-hidden="true" />
        <svg
          className="hero__pulse"
          viewBox="0 0 720 260"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M0 152 H168 L194 126 L220 180 L250 54 L278 152 H384 L408 126 L432 178 L462 72 L488 152 H720" />
        </svg>

        <SiteHeader theme="dark" />

        {DEMO_MODE ? (
          <div className="container hero__demo">
            <DemoBanner variant="dark">
              Sample hospitals and statuses are shown below. This is a demo, not a live
              emergency feed. In a real emergency, call 112.
            </DemoBanner>
          </div>
        ) : null}

        <div className="container hero__inner">
          <div className="hero__copy">
            <p className="hero__eyebrow">
              <span className="hero__pulse-dot" aria-hidden="true" />
              Road crash emergency care · Nigeria
            </p>
            <h1>
              Find a hospital that can take them.{' '}
              <span className="hero__accent">Now.</span>
            </h1>
            <p className="hero__lead">
              See which nearby hospitals are accepting emergency patients — and
              whether they have beds, oxygen and blood available right now.
            </p>
            <ul className="hero__assurances" aria-label="How SoteriaER helps">
              <li>
                <Radio size={16} aria-hidden="true" />
                Staff-reported status
              </li>
              <li>
                <Clock3 size={16} aria-hidden="true" />
                Refreshes every 15 seconds
              </li>
              <li>
                <Lock size={16} aria-hidden="true" />
                No account needed
              </li>
            </ul>
          </div>

          <div className="locator-card" id="locator-card">
            <div className="locator-card__head">
              <span className="locator-card__icon" aria-hidden="true">
                <MapPin size={21} />
              </span>
              <div>
                <h2>Where is the crash?</h2>
                <p>
                  Use your location for the closest options, or pick an area manually.
                </p>
              </div>
            </div>

            <button
              type="button"
              className="btn btn--locate"
              onClick={locateMe}
              disabled={locating}
            >
              {locating ? (
                <LoaderCircle className="spin" size={19} aria-hidden="true" />
              ) : (
                <LocateFixed size={19} aria-hidden="true" />
              )}
              {locating ? 'Finding your location…' : 'Use my location'}
            </button>

            <div className="or-divider" aria-hidden="true">
              <span>or choose an area</span>
            </div>

            <label htmlFor="area-select" className="sr-only">
              Choose an area
            </label>
            <div className="select-wrap">
              <select
                id="area-select"
                value={areaId}
                onChange={handleAreaChange}
                disabled={locating}
              >
                <option value="">Select an area…</option>
                {AREA_GROUPS.map((group) => (
                  <optgroup key={group.region} label={group.region}>
                    {group.areas.map((area) => (
                      <option key={area.id} value={area.id}>
                        {area.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <ChevronDown className="select-wrap__chevron" size={18} aria-hidden="true" />
            </div>

            {geoError ? (
              <p className="locator-error" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{geoError}</span>
              </p>
            ) : null}

            <div className="locator-card__foot">
              <span>
                <ShieldCheck size={14} aria-hidden="true" />
                Only used to sort nearby hospitals
              </span>
              {DEMO_MODE ? <span className="sample-chip">Sample data</span> : null}
            </div>
          </div>
        </div>
      </section>

      <main>
        <section
          className="results-section"
          ref={resultsRef}
          aria-labelledby="results-title"
          tabIndex={-1}
        >
          <div className="container">
            {!query ? (
              <div className="idle-view">
                <div className="section-heading">
                  <p className="eyebrow">After you share a location</p>
                  <h2 id="results-title">A clearer next step, in seconds.</h2>
                  <p className="section-heading__lead">
                    SoteriaER puts hospitals that have confirmed they can take
                    emergency patients first, then sorts each group by distance.
                  </p>
                </div>

                <div className="safety-grid">
                  <SafetyCard number="01" Icon={Radio} title="Status you can act on">
                    Hospitals that are accepting emergencies appear first. Stale
                    updates are clearly marked <strong>Unconfirmed</strong>, so you
                    know to call ahead.
                  </SafetyCard>
                  <SafetyCard number="02" Icon={BedDouble} title="Capacity at a glance">
                    See whether each hospital reports beds, oxygen and blood as
                    available, alongside its distance and the last update time.
                  </SafetyCard>
                  <SafetyCard number="03" Icon={PhoneCall} title="Call, directions, alert">
                    Call the hospital, open directions, or send an alert so its
                    emergency desk knows a crash victim may be on the way.
                  </SafetyCard>
                </div>

                <div className="truth-note">
                  <span className="truth-note__icon" aria-hidden="true">
                    <ShieldCheck size={20} />
                  </span>
                  <p>
                    <strong>No alert can promise a bed.</strong> An alert only tells
                    the hospital to expect a possible patient. Call ahead to confirm,
                    and call 112 if the person is in danger.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="results-head">
                  <div className="results-head__title">
                    <p className="eyebrow">Nearby emergency care</p>
                    <h2 id="results-title">Hospitals near {locationText}</h2>
                    <div className="results-summary">
                      {status === 'success' ? (
                        <>
                          <span className="summary-chip summary-chip--accepting">
                            <i aria-hidden="true" />
                            {summary.accepting} accepting now
                          </span>
                          <span className="summary-chip summary-chip--unconfirmed">
                            <i aria-hidden="true" />
                            {summary.unconfirmed} unconfirmed
                          </span>
                          <span className="summary-chip summary-chip--closed">
                            <i aria-hidden="true" />
                            {summary.closed} not accepting
                          </span>
                          <span className="summary-order">
                            Accepting first, then nearest
                          </span>
                        </>
                      ) : (
                        <span className="summary-loading" role="status">
                          <LoaderCircle
                            className={status === 'loading' ? 'spin' : ''}
                            size={15}
                            aria-hidden="true"
                          />
                          {status === 'loading'
                            ? 'Checking hospital statuses…'
                            : 'Location selected'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="results-head__meta">
                    {status === 'success' ? (
                      <div className="freshness">
                        <span className={`freshness__dot${online ? '' : ' is-offline'}`} aria-hidden="true" />
                        <span>
                          {lastCheckedLabel}
                          <small>
                            {online
                              ? `Refreshes every ${REFRESH_INTERVAL_MS / 1000}s`
                              : 'Waiting for connection'}
                          </small>
                        </span>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn--outline btn--refresh"
                      onClick={handleManualRefresh}
                      disabled={meta.refreshing || status === 'loading'}
                    >
                      <RefreshCw
                        className={meta.refreshing ? 'spin' : ''}
                        size={16}
                        aria-hidden="true"
                      />
                      {meta.refreshing ? 'Refreshing…' : 'Refresh'}
                    </button>
                  </div>
                </div>

                {topChange ? (
                  <div className="top-change" role="alert">
                    <span className="top-change__icon" aria-hidden="true">
                      <Siren size={22} />
                    </span>
                    <div className="top-change__body">
                      <p className="top-change__title">
                        {topChange.kind === 'removed'
                          ? `${topChange.oldName} is no longer listed.`
                          : `${topChange.oldName} just stopped accepting emergencies.`}
                      </p>
                      <p className="top-change__text">
                        {topChange.next ? (
                          <>
                            Next option:{' '}
                            <strong>{topChange.next.name}</strong>
                            {topChange.next.stale
                              ? ' — unconfirmed, call ahead before travelling.'
                              : ' is now the closest available hospital.'}
                          </>
                        ) : (
                          <>
                            No other hospital in this list is accepting emergencies.{' '}
                            <strong>Call 112 now</strong> or try another area.
                          </>
                        )}
                      </p>
                    </div>
                    {topChange.next ? (
                      <button
                        type="button"
                        className="btn btn--dark top-change__action"
                        onClick={handleViewNext}
                      >
                        View next option
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    ) : (
                      <a className="btn btn--danger top-change__action" href="tel:112">
                        <PhoneCall size={16} aria-hidden="true" />
                        Call 112
                      </a>
                    )}
                    <button
                      type="button"
                      className="top-change__close"
                      onClick={() => setTopChange(null)}
                      aria-label="Dismiss update"
                    >
                      <X size={18} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                {connectionProblem ? (
                  <div className="freshness-banner" role="status">
                    {online ? (
                      <ServerCrash size={18} aria-hidden="true" />
                    ) : (
                      <WifiOff size={18} aria-hidden="true" />
                    )}
                    <p>
                      {online ? (
                        <>
                          <strong>Couldn&apos;t refresh.</strong>{' '}
                          {meta.refreshError || 'The hospital service did not respond.'}{' '}
                          Showing {meta.fromCache ? 'saved' : 'the last'} results from{' '}
                          {formatRelativeTime(
                            meta.fromCache ? meta.cacheSavedAt : meta.lastUpdated,
                          )}
                          . Statuses may be out of date.
                        </>
                      ) : (
                        <>
                          <strong>You&apos;re offline.</strong> Showing results{' '}
                          {meta.fromCache ? 'saved' : 'from the last check'}{' '}
                          {formatRelativeTime(
                            meta.fromCache ? meta.cacheSavedAt : meta.lastUpdated,
                          )}
                          . Statuses may be out of date — call ahead.
                        </>
                      )}
                    </p>
                    {online ? (
                      <button
                        type="button"
                        className="btn btn--small btn--outline"
                        onClick={handleManualRefresh}
                        disabled={meta.refreshing}
                      >
                        Try again
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {showViewToggle ? (
                  <div className="view-toggle" role="group" aria-label="Choose results view">
                    <button
                      type="button"
                      className={view === 'list' ? 'is-active' : ''}
                      aria-pressed={view === 'list'}
                      onClick={() => setView('list')}
                    >
                      <List size={17} aria-hidden="true" />
                      List
                    </button>
                    <button
                      type="button"
                      className={view === 'map' ? 'is-active' : ''}
                      aria-pressed={view === 'map'}
                      onClick={() => setView('map')}
                    >
                      <MapIcon size={17} aria-hidden="true" />
                      Map
                    </button>
                  </div>
                ) : null}

                {status === 'loading' ? (
                  <div className="results-layout">
                    <div className="results-list-pane">
                      <HospitalListSkeleton count={3} />
                    </div>
                    <div className="results-map-pane">
                      <MapSkeleton />
                    </div>
                  </div>
                ) : null}

                {status === 'error' ? (
                  <div className="state-panel state-panel--error" role="alert">
                    <span className="state-panel__icon" aria-hidden="true">
                      <ServerCrash size={28} />
                    </span>
                    <h3>We couldn&apos;t load nearby hospitals</h3>
                    <p>{loadError}</p>
                    <div className="state-panel__actions">
                      <button
                        type="button"
                        className="btn btn--primary"
                        onClick={() => loadHospitals(query, 'initial')}
                      >
                        <RefreshCw size={17} aria-hidden="true" />
                        Try again
                      </button>
                      <button
                        type="button"
                        className="btn btn--outline"
                        onClick={scrollToLocator}
                      >
                        Choose another area
                      </button>
                    </div>
                  </div>
                ) : null}

                {status === 'success' && ranked.length === 0 ? (
                  <div className="state-panel">
                    <span className="state-panel__icon" aria-hidden="true">
                      <MapPin size={28} />
                    </span>
                    <h3>No hospitals listed near {locationText} yet</h3>
                    <p>
                      There are no hospitals in the current list for this location.
                      Try another area, or call 112 if this is an emergency.
                    </p>
                    <div className="state-panel__actions">
                      <button
                        type="button"
                        className="btn btn--primary"
                        onClick={scrollToLocator}
                      >
                        Try another area
                      </button>
                      <a className="btn btn--danger" href="tel:112">
                        <PhoneCall size={17} aria-hidden="true" />
                        Call 112
                      </a>
                    </div>
                  </div>
                ) : null}

                {hasResults ? (
                  <div className="results-layout">
                    <div
                      className={`results-list-pane${view === 'map' ? ' is-hidden-mobile' : ''}`}
                    >
                      {summary.accepting === 0 ? (
                        <div className="critical-banner" role="alert">
                          <AlertTriangle size={20} aria-hidden="true" />
                          <div>
                            <strong>
                              {summary.unconfirmed > 0
                                ? 'No hospital has confirmed it is accepting emergencies.'
                                : 'No hospital in this list is accepting emergencies.'}
                            </strong>
                            <p>
                              {summary.unconfirmed > 0
                                ? 'The options marked Unconfirmed last reported accepting patients. Call before you travel, or call 112.'
                                : 'Call 112 now. You can still call hospitals below directly.'}
                            </p>
                          </div>
                        </div>
                      ) : null}

                      <div className="hospital-list">
                        {ranked.map((hospital, index) => (
                          <HospitalCard
                            key={hospital.id}
                            hospital={hospital}
                            rank={index + 1}
                            isTop={topRecommended?.id === hospital.id}
                            sampleMode={DEMO_MODE}
                            origin={query}
                            alerted={alertedIds.has(String(hospital.id))}
                            onAlert={setAlertTarget}
                          />
                        ))}
                      </div>

                      <p className="list-footnote">
                        <Info size={16} aria-hidden="true" />
                        <span>
                          Statuses are reported by hospital staff and can change
                          quickly. Call ahead before you travel. Sending an alert
                          does not reserve a bed.
                        </span>
                      </p>
                    </div>

                    <div
                      className={`results-map-pane${view === 'list' ? ' is-hidden-mobile' : ''}`}
                    >
                      {showMap ? (
                        <Suspense fallback={<MapSkeleton />}>
                          <HospitalMap
                            hospitals={ranked}
                            userLocation={query}
                            topId={topRecommended?.id || null}
                            sampleMode={DEMO_MODE}
                            onSelect={handleMapSelect}
                          />
                        </Suspense>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container site-footer__inner">
          <div className="site-footer__brand">
            <Logo />
            <p>
              Helping people find emergency hospital care after a road crash in
              Nigeria.
            </p>
          </div>
          <div className="site-footer__links">
            <Link to="/login">Staff login</Link>
            <a href="tel:112">Emergency: call 112</a>
          </div>
          <p className="site-footer__legal">
            Statuses are supplied by hospital staff and can change. An alert is
            never a guarantee of a bed. SoteriaER does not provide medical advice.
          </p>
        </div>
      </footer>

      <AlertModal
        hospital={alertTarget}
        open={Boolean(alertTarget)}
        onClose={() => setAlertTarget(null)}
        onSent={handleAlertSent}
      />
    </div>
  );
}
