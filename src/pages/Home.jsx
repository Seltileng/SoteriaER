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
import SiteHeader from '../components/SiteHeader';
import Logo from '../components/Logo';
import HospitalCard from '../components/HospitalCard';
import ImageSlot from '../components/ImageSlot';
import { IMAGES } from '../images';
import AlertModal from '../components/AlertModal';
import {
  HospitalListSkeleton,
  MapSkeleton,
} from '../components/LoadingStates';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { REFRESH_INTERVAL_MS } from '../lib/config';
import { fetchNearbyHospitals } from '../lib/api';
import { reverseGeocode, searchPlaces } from '../lib/geocode';
import {
  emergencyInfoForCountry,
  emergencyTelHref,
  FALLBACK_EMERGENCY_NUMBER,
  getStoredCountryCode,
  primaryEmergencyNumber,
  setStoredCountryCode,
} from '../lib/emergency';
import { haversineKm } from '../lib/geo';
import { rankHospitals, summarizeHospitals } from '../lib/hospitals';
import { formatRelativeTime } from '../lib/format';

const HospitalMap = lazy(() => import('../components/HospitalMap'));

const CACHE_KEY = 'soteriaer_hospital_cache_v2';
const NEARBY_RADIUS_KM = 500;
const NEARBY_PAGE_SIZE = 50;
const ALERTED_KEY = 'soteriaer_alerted_hospitals_v1';
const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000;

function cacheKeyFor(query, demo) {
  return `${demo ? 'demo' : 'real'}:${query.lat.toFixed(5)}:${query.lng.toFixed(5)}`;
}

function readCache(query, demo) {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const store = JSON.parse(raw);
    const entry = store?.[cacheKeyFor(query, demo)];
    if (!entry || !Array.isArray(entry.hospitals)) return null;
    const savedMs = new Date(entry.savedAt).getTime();
    if (!Number.isFinite(savedMs) || Date.now() - savedMs > MAX_CACHE_AGE_MS) return null;
    if (entry.hospitals.some((hospital) => Boolean(hospital.isDemo) !== Boolean(demo))) return null;
    return entry;
  } catch {
    return null;
  }
}

function writeCache(query, hospitals, demo) {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    let store = raw ? JSON.parse(raw) : {};
    if (!store || typeof store !== 'object' || Array.isArray(store)) store = {};
    store[cacheKeyFor(query, demo)] = {
      hospitals,
      savedAt: new Date().toISOString(),
      label: query.label,
      isDemo: Boolean(demo),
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

function EmergencyPanel({ info, resolving }) {
  const numbers = info?.numbers || [];
  return (
    <section
      className="panel emergency-panel"
      id="emergency-panel"
      aria-labelledby="emergency-title"
    >
      <div className="panel__head">
        <div>
          <p className="eyebrow">Emergency numbers</p>
          <h2 id="emergency-title">
            {info ? info.name : 'Local emergency number'}
          </h2>
          <p>
            {info
              ? `Country-specific emergency contacts${info.capital ? ` · ${info.capital}` : ''}.`
              : 'Pick a location to see the emergency numbers for that country.'}
          </p>
        </div>
      </div>

      {resolving ? (
        <p className="field-hint" role="status">
          <LoaderCircle className="spin" size={14} aria-hidden="true" />
          Finding your country…
        </p>
      ) : null}

      {!info ? (
        <div className="callout callout--warning">
          <Info size={18} aria-hidden="true" />
          <p>
            We do not know your country yet. <strong>{FALLBACK_EMERGENCY_NUMBER}</strong>{' '}
            works in many countries, but local numbers can differ — search for your
            city to load the right ones.
          </p>
        </div>
      ) : numbers.length > 0 ? (
        <>
          <div className="emergency-numbers">
            {numbers.map((number) => (
              <a
                key={number}
                className="btn btn--emergency"
                href={emergencyTelHref(number)}
              >
                <PhoneCall size={17} aria-hidden="true" />
                Call {number}
              </a>
            ))}
          </div>
          {info.services ? (
            <dl className="emergency-services">
              {[
                ['Police', info.services.police],
                ['Ambulance', info.services.ambulance],
                ['Fire', info.services.fire],
              ]
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
            </dl>
          ) : null}
          {!info.verified ? (
            <div className="callout callout--warning" role="note">
              <AlertTriangle size={18} aria-hidden="true" />
              <p>
                <strong>Not independently verified.</strong> These candidate numbers
                were found in public listings but could not be confirmed against an
                official source. Confirm locally before relying on them.
              </p>
            </div>
          ) : null}
          {info.note ? <p className="field-hint emergency-note">{info.note}</p> : null}
          {info.source ? (
            <p className="field-hint">
              Source:{' '}
              <a href={info.source} target="_blank" rel="noopener noreferrer">
                {info.verified ? 'verified reference' : 'public listing'}
              </a>
            </p>
          ) : null}
        </>
      ) : (
        <div className="callout callout--warning" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <p>
            <strong>No emergency number could be verified for {info.name}.</strong>{' '}
            We have not guessed a number. Contact local emergency services or someone
            nearby who knows the local number.
          </p>
        </div>
      )}

      <p className="field-hint">
        <ShieldCheck size={14} aria-hidden="true" /> Numbers are shown for the
        selected country and may not cover every island or territory.
      </p>
    </section>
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
  const [countryCode, setCountryCode] = useState(getStoredCountryCode);
  const [reverseResolving, setReverseResolving] = useState(false);
  const [accountDemo, setAccountDemo] = useState(false);
  const [authToken, setAuthToken] = useState(null);
  const [testMode, setTestMode] = useState(false);

  const [status, setStatus] = useState('idle');
  const [hospitals, setHospitals] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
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
  const suppressPlaceSearchRef = useRef('');
  const reverseSeqRef = useRef(0);

  const demoMode = accountDemo || testMode;
  const emergencyInfo = emergencyInfoForCountry(countryCode);
  const primaryEmergency =
    emergencyInfo && emergencyInfo.numbers.length > 0
      ? primaryEmergencyNumber(emergencyInfo)
      : !emergencyInfo
        ? FALLBACK_EMERGENCY_NUMBER
        : null;
  const primaryEmergencyHref = primaryEmergency ? emergencyTelHref(primaryEmergency) : '';

  const ranked = useMemo(() => rankHospitals(hospitals), [hospitals]);
  const summary = useMemo(() => summarizeHospitals(ranked), [ranked]);
  const topRecommended = useMemo(
    () => ranked.find((hospital) => hospital.verified && hospital.accepting) || null,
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
      setPage(1);
      setHasMore(false);
      setTotalCount(0);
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
      const result = await fetchNearbyHospitals({
        lat: activeQuery.lat,
        lng: activeQuery.lng,
        radiusKm: NEARBY_RADIUS_KM,
        page: 1,
        pageSize: NEARBY_PAGE_SIZE,
        signal: controller.signal,
        demo: demoMode,
        token: authToken,
      });
      if (seq !== requestSeqRef.current) return;
      const list = result.hospitals;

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
      writeCache(activeQuery, withDistances, demoMode);
      setHospitals(withDistances);
      setPage(1);
      setHasMore(result.hasMore);
      setTotalCount(result.total);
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
        const cached = readCache(activeQuery, demoMode);
        if (cached) {
          const cachedList = cachedHospitalsFor(cached);
          topRef.current = topSnapshot(rankHospitals(cachedList)[0]);
          setHospitals(cachedList);
          setPage(1);
          setHasMore(false);
          setTotalCount(cachedList.length);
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
  }, [demoMode, authToken]);

  const loadMoreHospitals = useCallback(async () => {
    if (!query || loadingMore || !hasMore) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const result = await fetchNearbyHospitals({
        lat: query.lat,
        lng: query.lng,
        radiusKm: NEARBY_RADIUS_KM,
        page: nextPage,
        pageSize: NEARBY_PAGE_SIZE,
        demo: demoMode,
        token: authToken,
      });
      setHospitals((previous) => {
        const byId = new Map(previous.map((hospital) => [hospital.id, hospital]));
        result.hospitals.forEach((hospital) => byId.set(hospital.id, hospital));
        return [...byId.values()];
      });
      setPage(nextPage);
      setHasMore(result.hasMore);
      setTotalCount(result.total);
    } catch (error) {
      setMeta((previous) => ({
        ...previous,
        refreshError:
          error?.message || 'Could not load more hospitals. Please try again.',
      }));
    } finally {
      setLoadingMore(false);
    }
  }, [query, loadingMore, hasMore, page, demoMode, authToken]);

  // Detect whether a signed-in account is a demo account. Supabase is
  // imported lazily so the public search stays light.
  useEffect(() => {
    let active = true;
    let subscription = null;
    (async () => {
      try {
        const mod = await import('../lib/supabase');
        if (!mod.supabase) return;
        const applySession = async (session) => {
          if (!active) return;
          if (!session?.access_token) {
            setAccountDemo(false);
            setAuthToken(null);
            return;
          }
          const { data } = await mod.supabase
            .from('profiles')
            .select('is_demo')
            .eq('user_id', session.user.id)
            .maybeSingle();
          if (!active) return;
          const isDemo = Boolean(data?.is_demo);
          setAccountDemo(isDemo);
          setAuthToken(isDemo ? session.access_token : null);
        };
        const { data } = await mod.supabase.auth.getSession();
        await applySession(data.session);
        const listener = mod.supabase.auth.onAuthStateChange((_event, session) => {
          applySession(session);
        });
        subscription = listener?.data?.subscription || null;
      } catch {
        // Public search still works without a session.
      }
    })();
    return () => {
      active = false;
      subscription?.unsubscribe?.();
    };
  }, []);

  // Debounced type-ahead search (with caching in lib/geocode).
  useEffect(() => {
    const cleanQuery = placeQuery.trim();
    if (!cleanQuery || cleanQuery.length < 2 || !online) {
      setPlaceResults([]);
      setPlaceSearching(false);
      return undefined;
    }
    if (suppressPlaceSearchRef.current === cleanQuery) {
      suppressPlaceSearchRef.current = '';
      return undefined;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setPlaceSearching(true);
      try {
        const results = await searchPlaces(cleanQuery, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setPlaceResults(results);
        setPlaceError(
          results.length === 0
            ? `No matching place found for "${cleanQuery}". Try a nearby town or a broader search.`
            : '',
        );
      } catch (error) {
        if (error?.name === 'AbortError') return;
        setPlaceError(
          error?.message || 'Could not search places. Check your connection and try again.',
        );
      } finally {
        if (!controller.signal.aborted) setPlaceSearching(false);
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [placeQuery, online]);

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
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        setCountryCode(null);
        setStoredCountryCode(null);
        setQuery({
          lat,
          lng,
          label: 'Current location',
          source: 'geo',
        });
        const seq = reverseSeqRef.current + 1;
        reverseSeqRef.current = seq;
        setReverseResolving(true);
        reverseGeocode(lat, lng)
          .then((place) => {
            if (reverseSeqRef.current !== seq) return;
            setCountryCode(place?.countryCode || null);
            setStoredCountryCode(place?.countryCode || null);
          })
          .catch(() => {
            if (reverseSeqRef.current === seq) {
              setCountryCode(null);
              setStoredCountryCode(null);
            }
          })
          .finally(() => {
            if (reverseSeqRef.current === seq) setReverseResolving(false);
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
    if (cleanQuery.length < 2) {
      setPlaceError('Enter a city, town, state or address.');
      return;
    }
    if (!online) {
      setPlaceError('Location search needs a connection. Try again when you are online.');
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
        setPlaceError(`No matching place found for "${cleanQuery}". Try a nearby town or broader search.`);
      }
    } catch (error) {
      setPlaceError(
        error?.message || 'Could not search places. Try again, or call your local emergency number.',
      );
    } finally {
      setPlaceSearching(false);
    }
  };

  const handleSelectPlace = (place) => {
    suppressPlaceSearchRef.current = place.label;
    reverseSeqRef.current += 1;
    setReverseResolving(false);
    setPlaceResults([]);
    setPlaceError('');
    setPlaceQuery(place.label);
    setCountryCode(place.countryCode || null);
    setStoredCountryCode(place.countryCode || null);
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
    (hospitalId, hospital) => {
      setHospitals((previous) => {
        if (!hospital) return previous;
        if (previous.some((item) => String(item.id) === String(hospitalId))) {
          return previous;
        }
        return [...previous, hospital];
      });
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
      <SiteHeader theme="light" />

      <section className="hero">
        <div className="container hero__inner">
          <div className="hero__copy">
            <h1>Know where to go before you move.</h1>
            <p className="hero__lead">
              See which nearby hospitals are accepting road-crash patients now —
              beds, oxygen and blood included, anywhere in the world.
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
              {primaryEmergency ? (
                <a className="btn btn--emergency btn--large" href={primaryEmergencyHref}>
                  <PhoneCall size={19} aria-hidden="true" />
                  Call {primaryEmergency}
                </a>
              ) : (
                <a className="btn btn--emergency btn--large" href="#emergency-panel">
                  <PhoneCall size={19} aria-hidden="true" />
                  Local emergency numbers
                </a>
              )}
            </div>
            <p className="hero__note">No account needed to search.</p>
          </div>
          <ImageSlot image={IMAGES.hero} variant="hero" className="hero__image" />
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
                <h2>Where are you?</h2>
                <p>
                  Use your location for the closest options, or search for any city,
                  town, state or address worldwide.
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
              <span>or search worldwide for a country, city, town or address</span>
            </div>

            <form className="locator-search" onSubmit={handlePlaceSearch} noValidate>
              <div className="locator-search__field">
                <Search size={18} aria-hidden="true" />
                <label htmlFor="place-search" className="sr-only">
                  Search worldwide for a country, city, town or address
                </label>
                <input
                  id="place-search"
                  type="search"
                  inputMode="search"
                  value={placeQuery}
                  onChange={(event) => {
                    setPlaceQuery(event.target.value);
                    if (placeError) setPlaceError('');
                  }}
                  placeholder="e.g. Lagos, London, New York or 12 Allen Avenue"
                  autoComplete="off"
                  disabled={locating}
                  required
                />
              </div>
              <button
                type="submit"
                className="btn btn--outline"
                disabled={locating || !online}
              >
                {placeSearching ? (
                  <LoaderCircle className="spin" size={17} aria-hidden="true" />
                ) : (
                  <Search size={17} aria-hidden="true" />
                )}
                {placeSearching ? 'Searching…' : 'Search'}
              </button>
            </form>
            <p className="place-attribution">
              Search by{' '}
              <a href="https://photon.komoot.io/" target="_blank" rel="noopener noreferrer">
                Photon
              </a>{' '}
              · ©{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
                OpenStreetMap
              </a>{' '}
              contributors
            </p>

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
                Only used to sort nearby hospitals and show local emergency numbers
              </span>
              <label className="demo-toggle">
                <input
                  type="checkbox"
                  checked={demoMode}
                  disabled={accountDemo}
                  onChange={(event) => setTestMode(event.target.checked)}
                />
                <span>
                  Demo test mode {accountDemo ? '(demo account)' : '(sample hospitals only)'}
                </span>
              </label>
            </div>
          </div>

          <EmergencyPanel info={emergencyInfo} resolving={reverseResolving} />

            {!query ? null : (
              <>
                {demoMode ? (
                  <div className="demo-banner" role="status">
                    <Info size={18} aria-hidden="true" />
                    <p>
                      <strong>{accountDemo ? 'Demo account' : 'Demo test mode'}:</strong>{' '}
                      showing demo hospitals only. These are{' '}
                      <strong>not real hospitals</strong>; Call and Directions are
                      disabled and alerts stay inside demo data.
                    </p>
                  </div>
                ) : null}
                <div className="results-head">
                  <div className="results-head__title">
                    <p className="eyebrow">
                      {demoMode ? 'Demo hospitals — test data' : 'Nearby emergency care'}
                    </p>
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
                          <span className="summary-chip summary-chip--unknown">
                            <i aria-hidden="true" />
                            {summary.unknown} availability unknown
                          </span>
                          <span className="summary-order">
                            Verified fresh statuses first · showing {ranked.length}
                            {totalCount > ranked.length ? ` of ${totalCount}` : ''} nearby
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
                            <strong>
                              Call {primaryEmergency || 'your local emergency number'} now
                            </strong>{' '}
                            or try another location.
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
                    ) : primaryEmergency ? (
                      <a className="btn btn--emergency top-change__action" href={primaryEmergencyHref}>
                        <PhoneCall size={16} aria-hidden="true" />
                        Call {primaryEmergency}
                      </a>
                    ) : (
                      <a className="btn btn--emergency top-change__action" href="#emergency-panel">
                        <PhoneCall size={16} aria-hidden="true" />
                        Emergency numbers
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
                    <h3>
                      {demoMode
                        ? `No demo hospitals near ${locationText}`
                        : `No listed hospitals within ${NEARBY_RADIUS_KM} km of ${locationText}`}
                    </h3>
                    <p>
                      {demoMode
                        ? 'Demo mode only lists seeded demo hospitals, which are not real hospitals. Turn off demo mode to search real listings.'
                        : 'No verified or directory-listed hospitals were found in this radius. Search another city or address, or call your local emergency number now if this is an emergency.'}
                    </p>
                    <div className="state-panel__actions">
                      <button
                        type="button"
                        className="btn btn--primary"
                        onClick={scrollToLocator}
                      >
                        Search another location
                      </button>
                      {primaryEmergency ? (
                        <a className="btn btn--emergency" href={primaryEmergencyHref}>
                          <PhoneCall size={17} aria-hidden="true" />
                          Call {primaryEmergency}
                        </a>
                      ) : (
                        <a className="btn btn--emergency" href="#emergency-panel">
                          <PhoneCall size={17} aria-hidden="true" />
                          Emergency numbers
                        </a>
                      )}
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
                                ? 'No verified hospital has confirmed it is accepting emergencies.'
                                : summary.unknown > 0
                                  ? 'No verified hospital here has a known availability status.'
                                  : 'No hospital in this list is accepting emergencies.'}
                            </strong>
                            <p>
                              {summary.unconfirmed > 0
                                ? `The options marked Unconfirmed last reported accepting patients. Call before you travel, or call ${primaryEmergency || 'your local emergency number'}.`
                                : summary.unknown > 0
                                  ? `Listings marked “Listed, availability unknown” are unverified directory entries. Call ahead, or call ${primaryEmergency || 'your local emergency number'} if this is an emergency.`
                                  : `Call ${primaryEmergency || 'your local emergency number'} now. You can still call hospitals below directly.`}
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

                      {hasMore ? (
                        <div className="load-more">
                          <button
                            type="button"
                            className="btn btn--outline"
                            onClick={loadMoreHospitals}
                            disabled={loadingMore}
                          >
                            {loadingMore ? (
                              <LoaderCircle className="spin" size={16} aria-hidden="true" />
                            ) : null}
                            {loadingMore
                              ? 'Loading more…'
                              : `Load more hospitals${totalCount > ranked.length ? ` (${totalCount - ranked.length} remaining)` : ''}`}
                          </button>
                        </div>
                      ) : null}

                      <p className="list-footnote">
                        <Info size={16} aria-hidden="true" />
                        <span>
                          Statuses are reported by hospital staff and can change quickly. Unverified directory listings have unknown availability and cannot receive alerts. Call ahead before you travel. Sending an alert does not reserve a bed.
                        </span>
                      </p>
                    </div>

                    <div
                      className={`results-map-pane${view === 'list' ? ' is-hidden-mobile' : ''}`}
                    >
                      {showMap ? (
                        <Suspense fallback={<MapSkeleton />}>
                          <HospitalMap
                            query={query}
                            demo={demoMode}
                            token={authToken}
                            topId={topRecommended?.id || null}
                            onSelect={handleMapSelect}
                            refreshKey={meta.lastUpdated}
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
            <p className="eyebrow">How it works</p>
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
            <ImageSlot image={IMAGES.screenshot} variant="screenshot" className="landing-section__screenshot" />
          </div>
        </section>

        <section className="landing-section landing-section--alt" aria-labelledby="why-title">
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
            <ImageSlot image={IMAGES.reason} variant="standard" />
          </div>
        </section>

        <section className="landing-section" aria-labelledby="hospitals-title">
          <div className="container landing-split">
            <div className="landing-split__copy">
              <p className="eyebrow">For hospitals</p>
              <h2 id="hospitals-title">Tell people you can help — before they set out.</h2>
              <ul className="benefit-list">
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>Show your live status: accepting or not, beds, oxygen and blood.</span>
                </li>
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>Get an alert when someone is on the way to you.</span>
                </li>
                <li>
                  <Check size={20} aria-hidden="true" />
                  <span>No patient names or private details are collected.</span>
                </li>
              </ul>
              <Link className="btn btn--primary btn--large" to="/login">
                Register your hospital
              </Link>
            </div>
            <ImageSlot image={IMAGES.hospital} variant="standard" />
          </div>
        </section>

        <section className="landing-section landing-section--alt" aria-labelledby="faq-title">
          <div className="container faq">
            <p className="eyebrow">Questions</p>
            <h2 id="faq-title">Frequently asked questions</h2>
            <details className="faq__item">
              <summary>Is it free?</summary>
              <p>Yes. SoteriaER is free to use, and you do not need an account to search.</p>
            </details>
            <details className="faq__item">
              <summary>How are statuses kept accurate?</summary>
              <p>
                Hospital staff update their own status. SoteriaER shows when each
                status was last updated. If an update is old, the hospital is
                marked <strong>Unconfirmed</strong> — call ahead before you travel.
              </p>
            </details>
            <details className="faq__item">
              <summary>Does an alert reserve a bed?</summary>
              <p>
                No. An alert only tells the hospital to expect a possible patient.
                Call ahead to confirm they can take you.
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
            <a href="#emergency-panel">Local emergency numbers</a>
            {primaryEmergency ? (
              <a href={primaryEmergencyHref}>Emergency: call {primaryEmergency}</a>
            ) : null}
            <Link to="/login">Staff login</Link>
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
        token={authToken}
        onClose={() => setAlertTarget(null)}
        onSent={handleAlertSent}
      />
    </div>
  );
}
