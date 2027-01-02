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
  BellRing,
  Check,
  Info,
  List,
  LoaderCircle,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  PhoneCall,
  RefreshCw,
  Search,
  ServerCrash,
  ShieldCheck,
  Siren,
  WifiOff,
  X,
} from 'lucide-react';
import '@fontsource-variable/roboto';
import SiteHeader from '../components/SiteHeader';
import Logo from '../components/Logo';
import HospitalCard from '../components/HospitalCard';
import { IMAGES } from '../images';
import AlertModal from '../components/AlertModal';
import {
  HospitalListSkeleton,
  MapSkeleton,
} from '../components/LoadingStates';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  EMERGENCY_HREF,
  EMERGENCY_NUMBER,
  REFRESH_INTERVAL_MS,
} from '../lib/config';
import { fetchHospitals } from '../lib/api';
import { searchPlaces } from '../lib/geocode';
import { haversineKm } from '../lib/geo';
import { rankHospitals, summarizeHospitals } from '../lib/hospitals';
import { formatRelativeTime } from '../lib/format';

const HospitalMap = lazy(() => import('../components/HospitalMap'));

const CACHE_KEY = 'soteriaer_hospital_cache_v1';
const ALERTED_KEY = 'soteriaer_alerted_hospitals_v1';
const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000;

function cacheKeyFor(query) {
  return `live:${query.lat.toFixed(5)}:${query.lng.toFixed(5)}`;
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
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState([]);
  const [placeSearching, setPlaceSearching] = useState(false);
  const [placeError, setPlaceError] = useState('');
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

  // Hero "Find a hospital now" triggers geolocation; if that fails, bring
  // the locator card (error + city/address search) into view.
  useEffect(() => {
    if (!geoError) return undefined;
    const timer = window.setTimeout(() => {
      document
        .getElementById('locator-card')
        ?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [geoError]);

  const locateMe = () => {
    setGeoError('');
    if (!('geolocation' in navigator)) {
      setGeoError('Location is not available on this device. Search for a city or address below.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        setPlaceError('');
        setPlaceResults([]);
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
          1: 'Location access is blocked. Search for a city or address below instead.',
          2: 'We could not get your location. Search for a city or address below instead.',
          3: 'Location took too long. Try again or search for a city or address below.',
        };
        setGeoError(
          messages[error.code] ||
            'We could not get your location. Search for a city or address below.',
        );
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 },
    );
  };

  const handlePlaceSearch = async (event) => {
    event.preventDefault();
    const cleanQuery = placeQuery.trim();
    if (!cleanQuery) {
      setPlaceError('Enter a city or address in Nigeria.');
      return;
    }
    if (!online) {
      setPlaceError('City and address search needs a connection. Try again when you are online.');
      return;
    }
    setPlaceSearching(true);
    setPlaceError('');
    setPlaceResults([]);
    setGeoError('');
    try {
      const results = await searchPlaces(cleanQuery);
      setPlaceResults(results);
      if (results.length === 0) {
        setPlaceError(
          `No matching city or address found for "${cleanQuery}". Try a nearby town, or call ${EMERGENCY_NUMBER}.`,
        );
      }
    } catch (error) {
      setPlaceError(
        error?.message || `Could not search cities and addresses. Try again, or call ${EMERGENCY_NUMBER}.`,
      );
    } finally {
      setPlaceSearching(false);
    }
  };

  const handleSelectPlace = (place) => {
    setPlaceResults([]);
    setPlaceError('');
    setPlaceQuery(place.label);
    setQuery({
      lat: place.lat,
      lng: place.lng,
      label: place.label,
      source: 'search',
    });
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
      document.getElementById('place-search')?.focus({ preventScroll: true });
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
      <SiteHeader theme="light" showAuth />

      <section className="hero">
        <div className="container hero__inner">
          <div className="hero__copy">
            <h1>Know where to go before you move.</h1>
            <p className="hero__lead">
              Find verified hospitals in Nigeria that are accepting emergency
              patients now — beds, oxygen and blood included. You can also book
              a virtual doctor consultation from home.
            </p>
            <div className="hero__actions">
              <button
                type="button"
                className="btn btn--primary btn--large hero__find"
                onClick={locateMe}
                disabled={locating}
              >
                {locating ? (
                  <LoaderCircle className="spin" size={19} aria-hidden="true" />
                ) : (
                  <LocateFixed size={19} aria-hidden="true" />
                )}
                {locating ? 'Finding your location…' : 'Find a hospital now'}
              </button>
              <a className="btn btn--emergency btn--large" href={EMERGENCY_HREF}>
                <PhoneCall size={19} aria-hidden="true" />
                Call {EMERGENCY_NUMBER}
              </a>
            </div>
            <p className="hero__note">
              No account needed to search for a hospital.
            </p>
          </div>
        </div>
      </section>

      <main>
        <section
          className="results-section"
          ref={resultsRef}
          aria-label="Find a hospital"
          tabIndex={-1}
        >
          <div className="container">
          <div className="locator-card" id="locator-card">
            <div className="locator-card__head">
              <span className="locator-card__icon" aria-hidden="true">
                <MapPin size={21} />
              </span>
              <div>
                <h2>Where do you need emergency care?</h2>
                <p>
                  Use your location for the closest options, or search for a city or
                  address.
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
              <span>or search for a city or address</span>
            </div>

            <form className="locator-search" onSubmit={handlePlaceSearch} noValidate>
              <div className="locator-search__field">
                <Search size={18} aria-hidden="true" />
                <label htmlFor="place-search" className="sr-only">
                  Search for a city or address
                </label>
                <input
                  id="place-search"
                  type="search"
                  inputMode="search"
                  value={placeQuery}
                  onChange={(event) => {
                    setPlaceQuery(event.target.value);
                    if (placeError) setPlaceError('');
                    if (placeResults.length > 0) setPlaceResults([]);
                  }}
                  placeholder="e.g. Yaba, Lagos or 12 Allen Avenue, Ikeja"
                  autoComplete="off"
                  disabled={placeSearching || locating}
                  required
                />
              </div>
              <button
                type="submit"
                className="btn btn--outline"
                disabled={placeSearching || locating || !online}
              >
                {placeSearching ? (
                  <LoaderCircle className="spin" size={17} aria-hidden="true" />
                ) : (
                  <Search size={17} aria-hidden="true" />
                )}
                {placeSearching ? 'Searching…' : 'Search'}
              </button>
            </form>

            {placeResults.length > 0 ? (
              <ul className="place-results" aria-label="Search results">
                {placeResults.map((place) => (
                  <li key={place.id}>
                    <button
                      type="button"
                      className="place-result"
                      onClick={() => handleSelectPlace(place)}
                    >
                      <MapPin size={16} aria-hidden="true" />
                      <span>{place.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {placeError ? (
              <p className="locator-error" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{placeError}</span>
              </p>
            ) : null}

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
            </div>
          </div>

            {!query ? null : (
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
                            <strong>Call 112 now</strong> or try another location.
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
                      <a className="btn btn--emergency top-change__action" href={EMERGENCY_HREF}>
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
                        Change location
                      </button>
                    </div>
                  </div>
                ) : null}

                {status === 'success' && ranked.length === 0 ? (
                  <div className="state-panel">
                    <span className="state-panel__icon" aria-hidden="true">
                      <MapPin size={28} />
                    </span>
                    <h3>No verified hospitals near {locationText}</h3>
                    <p>
                      SoteriaER has no verified hospital listings near this location.
                      Search another city or address, or call {EMERGENCY_NUMBER} now if
                      this is an emergency.
                    </p>
                    <div className="state-panel__actions">
                      <button
                        type="button"
                        className="btn btn--primary"
                        onClick={scrollToLocator}
                      >
                        Search another location
                      </button>
                      <a className="btn btn--emergency" href={EMERGENCY_HREF}>
                        <PhoneCall size={17} aria-hidden="true" />
                        Call {EMERGENCY_NUMBER}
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
        <section className="landing-section" aria-labelledby="how-title">
          <div className="container">
            <p className="eyebrow">How emergency search works</p>
            <h2 id="how-title">Three steps.</h2>
            <div className="safety-grid">
              <SafetyCard number="1" Icon={MapPin} title="Share your location">
                Tap <strong>Find a hospital now</strong>, or search for a city or
                address. No account is needed.
              </SafetyCard>
              <SafetyCard number="2" Icon={BedDouble} title="Pick an available hospital">
                Hospitals that are accepting come first, nearest first. Beds,
                oxygen and blood are shown for each one.
              </SafetyCard>
              <SafetyCard number="3" Icon={BellRing} title="Alert it and head there">
                Send a short alert, call ahead, then go. An alert does not
                reserve a bed.
              </SafetyCard>
            </div>
          </div>
        </section>

        <section
          className="landing-section landing-section--alt"
          aria-labelledby="why-title"
        >
          <div className="container landing-split">
            <div className="landing-split__copy">
              <p className="eyebrow">Why SoteriaER</p>
              <h2 id="why-title">Why I built SoteriaER</h2>
              <p>
                In a medical emergency, the nearest hospital isn’t always one that
                can help. It may have no free bed, oxygen, blood or staff, and
                each wrong stop costs time. I built SoteriaER so people can know
                where to go before they move.
              </p>
              <blockquote className="who-quote">
                <p>
                  “Over half of deaths in low- and middle-income countries could
                  be addressed with effective emergency care.”
                </p>
                <cite>World Health Organization</cite>
              </blockquote>
            </div>
            <figure className="landing-figure landing-figure--portrait">
              <img
                src={IMAGES.why.src}
                alt={IMAGES.why.alt}
                width={IMAGES.why.width}
                height={IMAGES.why.height}
                loading="lazy"
                decoding="async"
              />
            </figure>
          </div>
        </section>

        <section className="landing-section" aria-labelledby="virtual-title">
          <div className="container landing-split">
            <div className="landing-split__copy">
              <p className="eyebrow">Virtual doctor consultations</p>
              <h2 id="virtual-title">Talk to a verified doctor without travelling.</h2>
              <p>
                Create a patient account, choose an approved doctor and book an
                available video consultation slot. Consultations happen through a
                private video link, and your health profile and notes are encrypted.
              </p>
              <ul className="benefit-list">
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>
                    Every doctor is verified by an admin before their profile can
                    be listed or booked.
                  </span>
                </li>
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>
                    Pay in naira or US dollars through Paystack. Cancelling a paid
                    appointment before it is completed triggers a full refund.
                  </span>
                </li>
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>
                    An emergency virtual consultation is free — no fee, commission
                    or donation.
                  </span>
                </li>
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>
                    After a completed consultation, rate your doctor from 1 to 5.
                    A doctor’s average rating is shown publicly after 50 ratings.
                  </span>
                </li>
              </ul>
              <p className="fee-note">
                <strong>Consultation fees.</strong> Each doctor sets a fee from
                ₦100 to ₦10,000,000. SoteriaER keeps 4%; an affiliated hospital
                receives 1%; the doctor receives the rest. You can add an optional
                2% donation to an active cause.
              </p>
              <div className="landing-actions">
                <Link className="btn btn--primary btn--large" to="/signup?type=patient">
                  Book a doctor
                </Link>
              </div>
            </div>
            <figure className="landing-figure">
              <img
                src={IMAGES.doctor.src}
                alt={IMAGES.doctor.alt}
                width={IMAGES.doctor.width}
                height={IMAGES.doctor.height}
                loading="lazy"
                decoding="async"
              />
            </figure>
          </div>
        </section>

        <section
          className="landing-section landing-section--alt"
          aria-labelledby="hospitals-title"
        >
          <div className="container landing-split">
            <div className="landing-split__copy">
              <p className="eyebrow">For hospitals and doctors</p>
              <h2 id="hospitals-title">
                Put your team on the map — and online.
              </h2>
              <p>
                Hospitals register their location and go live after an admin
                verifies the account. They can then update emergency status,
                receive alerts, invite their doctors and manage appointments.
              </p>
              <ul className="benefit-list">
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>
                    Show your live status in the public search: accepting or not,
                    beds, oxygen and blood.
                  </span>
                </li>
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>
                    Doctors upload a PDF credential for admin verification before
                    they appear in patient search.
                  </span>
                </li>
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>
                    Verified hospitals can invite doctors and receive 1% of the
                    consultation fees of their affiliated doctors.
                  </span>
                </li>
              </ul>
              <div className="landing-actions">
                <Link
                  className="btn btn--primary btn--large"
                  to="/signup?type=hospital"
                >
                  Register your hospital
                </Link>
                <Link className="btn btn--outline btn--large" to="/signup?type=doctor">
                  Join as a doctor
                </Link>
              </div>
            </div>
            <figure className="landing-figure">
              <img
                src={IMAGES.hospital.src}
                alt={IMAGES.hospital.alt}
                width={IMAGES.hospital.width}
                height={IMAGES.hospital.height}
                loading="lazy"
                decoding="async"
              />
            </figure>
          </div>
        </section>

        <section className="landing-section" aria-labelledby="faq-title">
          <div className="container faq">
            <p className="eyebrow">Questions</p>
            <h2 id="faq-title">Frequently asked questions</h2>
            <details className="faq__item">
              <summary>Is it free?</summary>
              <p>
                Finding a hospital, calling and sending an alert are free, and no
                account is needed. Emergency virtual consultations are also free.
                Other virtual consultations are paid at the doctor’s fee.
              </p>
            </details>
            <details className="faq__item">
              <summary>How are hospital statuses kept accurate?</summary>
              <p>
                Hospital staff update their own status. SoteriaER shows when each
                status was last updated. If an update is old, the hospital is
                marked <strong>Unconfirmed</strong> — call ahead before you travel.
              </p>
            </details>
            <details className="faq__item">
              <summary>How are doctors verified?</summary>
              <p>
                A doctor uploads a PDF credential, which is stored privately and
                reviewed by an admin. Only doctors who are approved, have set a
                consultation fee and, where applicable, are linked to a verified
                hospital can be listed and booked.
              </p>
            </details>
            <details className="faq__item">
              <summary>How do payments and refunds work?</summary>
              <p>
                Virtual consultations are paid through Paystack in naira or US
                dollars. Card details are handled by Paystack and never stored by
                SoteriaER. If you cancel a paid appointment before it is completed,
                the payment is refunded in full through Paystack.
              </p>
            </details>
            <details className="faq__item">
              <summary>When can I rate a doctor?</summary>
              <p>
                You can rate a doctor once after a completed consultation, from 1
                to 5 with an optional comment. A doctor’s average rating is shown
                publicly only after 50 ratings.
              </p>
            </details>
            <details className="faq__item">
              <summary>Does an alert reserve a bed?</summary>
              <p>
                No. An alert only tells the hospital to expect a possible patient.
                Call ahead to confirm they can take you. Keep patient names and
                private details out of the alert note.
              </p>
            </details>
          </div>
        </section>

      </main>

      <footer className="site-footer">
        <div className="container site-footer__inner">
          <div className="site-footer__brand">
            <Logo />
            <p>Find a hospital that can take you, before you move.</p>
          </div>
          <nav className="site-footer__links" aria-label="Footer">
            <a href={EMERGENCY_HREF}>Emergency: call {EMERGENCY_NUMBER}</a>
            <Link to="/login">Log in</Link>
            <Link to="/signup">Sign up</Link>
            <Link to="/privacy">Privacy</Link>
          </nav>
          <p className="site-footer__legal">
            Statuses are reported by hospital staff and can change. An alert is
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
