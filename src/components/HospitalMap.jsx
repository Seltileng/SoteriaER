import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LoaderCircle, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  AVAILABILITY_LABEL,
  MAP_STATUS_LABEL,
  availabilityOf,
  markerStatusOf,
  rankHospitals,
} from '../lib/hospitals';
import { fetchNearbyHospitals } from '../lib/api';
import {
  directionsUrl,
  formatDistance,
  formatRelativeTime,
  telHref,
} from '../lib/format';

const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const WORLD_CENTER = [20, 0];
const WORLD_ZOOM = 2;
const MAP_PAGE_SIZE = 1000;
const MAX_VISIBLE_PAGES = 12;

function markerHtml(status, isTop) {
  return `<div class="map-pin map-pin--${status}${isTop ? ' map-pin--top' : ''}">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z"/></svg>
  </div>`;
}

function popupStatusText(hospital, availability) {
  if (availability === 'unknown') return AVAILABILITY_LABEL.unknown;
  if (availability === 'accepting') return 'Verified · Accepting emergencies';
  if (availability === 'unconfirmed') return 'Verified · Unconfirmed, call ahead';
  return 'Verified · Not accepting emergencies';
}

function buildPopup(hospital, availability, userLocation) {
  const root = document.createElement('div');
  root.className = 'map-popup';

  const status = document.createElement('span');
  status.className = `map-popup__status map-popup__status--${availability}`;
  status.textContent = popupStatusText(hospital, availability);
  root.appendChild(status);

  const name = document.createElement('strong');
  name.className = 'map-popup__name';
  name.textContent = hospital.name;
  root.appendChild(name);

  if (hospital.isDemo) {
    const demo = document.createElement('span');
    demo.className = 'map-popup__demo';
    demo.textContent = 'Demo, not a real hospital';
    root.appendChild(demo);
  }

  const address = document.createElement('span');
  address.className = 'map-popup__meta';
  const addressText = [hospital.state, hospital.country].filter(Boolean).join(', ');
  address.textContent = `Address: ${addressText || 'not provided'}`;
  root.appendChild(address);

  const update = document.createElement('span');
  update.className = 'map-popup__meta';
  update.textContent = `Last update: ${formatRelativeTime(hospital.updatedAt)}`;
  root.appendChild(update);

  if (hospital.emergencyNumber || hospital.phone) {
    const number = document.createElement('span');
    number.className = 'map-popup__meta';
    number.textContent = `Emergency number: ${hospital.emergencyNumber || hospital.phone}`;
    root.appendChild(number);
  }

  if (Number.isFinite(hospital.distanceKm)) {
    const meta = document.createElement('span');
    meta.className = 'map-popup__meta';
    meta.textContent = `${formatDistance(hospital.distanceKm)} from search location`;
    root.appendChild(meta);
  }

  const actions = document.createElement('div');
  actions.className = 'map-popup__actions';

  const callHref = hospital.isDemo
    ? ''
    : telHref(hospital.phone || hospital.emergencyNumber);
  if (hospital.isDemo) {
    const call = document.createElement('button');
    call.type = 'button';
    call.className = 'map-popup__call';
    call.disabled = true;
    call.title = 'Disabled for demo hospitals';
    call.textContent = 'Call';
    actions.appendChild(call);
  } else if (callHref) {
    const call = document.createElement('a');
    call.className = 'map-popup__call';
    call.href = callHref;
    call.textContent = 'Call';
    actions.appendChild(call);
  }

  const hasDirections =
    Number.isFinite(hospital.lat) && Number.isFinite(hospital.lng);
  if (hospital.isDemo) {
    const directions = document.createElement('button');
    directions.type = 'button';
    directions.className = 'map-popup__details';
    directions.disabled = true;
    directions.title = 'Disabled for demo hospitals';
    directions.textContent = 'Directions';
    actions.appendChild(directions);
  } else if (hasDirections) {
    const directions = document.createElement('a');
    directions.className = 'map-popup__details';
    directions.href = directionsUrl(hospital, userLocation);
    directions.target = '_blank';
    directions.rel = 'noopener noreferrer';
    directions.textContent = 'Directions';
    actions.appendChild(directions);
  }

  const details = document.createElement('button');
  details.type = 'button';
  details.className = 'map-popup__details';
  details.textContent = 'View details';
  details.dataset.hospitalId = hospital.id;
  actions.appendChild(details);

  root.appendChild(actions);
  return root;
}

function clusterIcon(count) {
  return L.divIcon({
    className: 'soteria-cluster-icon',
    html: `<div class="map-cluster" aria-label="${count} hospitals in this area"><span>${count}</span></div>`,
    iconSize: [46, 46],
    iconAnchor: [23, 23],
  });
}

export default function HospitalMap({
  query,
  demo = false,
  token = null,
  topId = null,
  onSelect,
  refreshKey = null,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tilesRef = useRef(null);
  const markersRef = useRef(null);
  const scheduleLoadRef = useRef(null);
  const propsRef = useRef({ query, demo, token, topId, onSelect });
  const lastRefreshRef = useRef(refreshKey);
  const online = useOnlineStatus();
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [tileError, setTileError] = useState(false);
  const [zoomTick, setZoomTick] = useState(0);

  useEffect(() => {
    propsRef.current = { query, demo, token, topId, onSelect };
  }, [query, demo, token, topId, onSelect]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const map = L.map(container, {
      zoomControl: false,
      attributionControl: true,
      scrollWheelZoom: false,
      minZoom: 2,
      maxZoom: 18,
    });
    map.attributionControl.setPrefix('');

    const initial = propsRef.current.query;
    const initialCoordsValid =
      initial && Number.isFinite(initial.lat) && Number.isFinite(initial.lng);
    map.setView(
      initialCoordsValid ? [initial.lat, initial.lng] : WORLD_CENTER,
      initialCoordsValid ? 11 : WORLD_ZOOM,
    );

    L.control.zoom({ position: 'topright' }).addTo(map);

    const tiles = L.tileLayer(OSM_TILES, {
      maxZoom: 19,
      attribution: OSM_ATTRIBUTION,
    });
    let loadedTiles = 0;
    tiles.on('tileload', () => {
      loadedTiles += 1;
      setTileError(false);
    });
    tiles.on('tileerror', () => {
      if (loadedTiles === 0) setTileError(true);
    });
    tiles.addTo(map);

    mapRef.current = map;
    tilesRef.current = tiles;
    markersRef.current = L.layerGroup().addTo(map);

    let fetchSeq = 0;
    let abortController = null;
    let debounceTimer = null;

    const loadVisible = async () => {
      const seq = ++fetchSeq;
      abortController?.abort();
      const controller = new AbortController();
      abortController = controller;
      setLoading(true);

      try {
        const leafletBounds = map.getBounds();
        const center = map.getCenter();
        let west = leafletBounds.getWest();
        let east = leafletBounds.getEast();
        const south = Math.max(-90, leafletBounds.getSouth());
        const north = Math.min(90, leafletBounds.getNorth());

        if (east - west >= 359.9) {
          west = -180;
          east = 180;
        } else {
          while (west < -180) {
            west += 360;
            east += 360;
          }
          while (west > 180) {
            west -= 360;
            east -= 360;
          }
          while (east > 180) east -= 360;
        }

        const bounds = { south, west, north, east };
        const all = [];
        let page = 1;
        let hasMore = false;
        do {
          const result = await fetchNearbyHospitals({
            bounds,
            lat: center.lat,
            lng: center.lng,
            page,
            pageSize: MAP_PAGE_SIZE,
            token: propsRef.current.token,
            demo: propsRef.current.demo,
            signal: controller.signal,
          });
          all.push(...result.hospitals);
          hasMore = result.hasMore;
          page += 1;
        } while (hasMore && page <= MAX_VISIBLE_PAGES);

        if (seq !== fetchSeq) return;
        const byId = new Map();
        all.forEach((hospital) => byId.set(hospital.id, hospital));
        setHospitals([...byId.values()]);
        setLoadError('');
      } catch (error) {
        if (error?.name === 'AbortError' || seq !== fetchSeq) return;
        setLoadError(
          error?.message || 'Could not load hospitals in this map area.',
        );
      } finally {
        if (seq === fetchSeq) setLoading(false);
      }
    };

    const scheduleLoad = (immediate = false) => {
      window.clearTimeout(debounceTimer);
      if (immediate) {
        loadVisible();
      } else {
        debounceTimer = window.setTimeout(loadVisible, 350);
      }
    };
    scheduleLoadRef.current = scheduleLoad;

    const handleMoveEnd = () => {
      setZoomTick((value) => value + 1);
      scheduleLoad(false);
    };
    map.on('moveend zoomend', handleMoveEnd);

    let resizeObserver;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => map.invalidateSize());
      resizeObserver.observe(container);
    }
    const frame = window.requestAnimationFrame(() => {
      map.invalidateSize();
    });

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(debounceTimer);
      abortController?.abort();
      fetchSeq += 1;
      map.off('moveend zoomend', handleMoveEnd);
      resizeObserver?.disconnect();
      map.remove();
      scheduleLoadRef.current = null;
      mapRef.current = null;
      tilesRef.current = null;
      markersRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!query || !Number.isFinite(query.lat) || !Number.isFinite(query.lng)) {
      map.setView(WORLD_CENTER, WORLD_ZOOM, { animate: false });
      scheduleLoadRef.current?.(true);
      return;
    }
    map.setView([query.lat, query.lng], 11, { animate: false });
    scheduleLoadRef.current?.(true);
  }, [query]);

  useEffect(() => {
    if (refreshKey === lastRefreshRef.current) return;
    lastRefreshRef.current = refreshKey;
    scheduleLoadRef.current?.(true);
  }, [refreshKey]);

  useEffect(() => {
    if (!online) {
      setTileError(true);
      return;
    }
    const tiles = tilesRef.current;
    if (tiles) {
      const map = mapRef.current;
      const center = map?.getCenter();
      const zoom = map?.getZoom();
      tiles.redraw();
      if (map && center && Number.isFinite(zoom)) {
        map.setView(center, zoom, { animate: false });
      }
    }
  }, [online]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const ranked = rankHospitals(hospitals);
    const zoom = map.getZoom();
    const cellSize =
      zoom <= 3 ? 68 : zoom <= 6 ? 58 : zoom <= 9 ? 48 : zoom <= 12 ? 38 : 0;

    const addHospitalMarker = (hospital) => {
      const availability = availabilityOf(hospital);
      const status = markerStatusOf(hospital);
      const isTop = hospital.id === topId;
      const marker = L.marker([hospital.lat, hospital.lng], {
        icon: L.divIcon({
          className: `soteria-marker soteria-marker--${status}`,
          html: markerHtml(status, isTop),
          iconSize: isTop ? [44, 52] : [36, 44],
          iconAnchor: isTop ? [22, 50] : [18, 42],
          popupAnchor: [0, isTop ? -46 : -38],
        }),
        title: `${hospital.name} — ${MAP_STATUS_LABEL[status]}`,
        alt: `${hospital.name}, ${MAP_STATUS_LABEL[status]}`,
        keyboard: true,
        riseOnHover: true,
        zIndexOffset: isTop ? 600 : 0,
      });

      const popup = buildPopup(hospital, availability, propsRef.current.query);
      popup
        .querySelector('.map-popup__details[data-hospital-id]')
        ?.addEventListener('click', () => {
          map.closePopup();
          propsRef.current.onSelect?.(hospital.id, hospital);
        });
      marker.bindPopup(popup, {
        className: 'soteria-popup',
        maxWidth: 280,
        minWidth: 230,
        closeButton: true,
        autoPanPadding: [24, 24],
      });
      marker.bindTooltip(`${hospital.name} · ${MAP_STATUS_LABEL[status]}`, {
        direction: 'top',
        offset: [0, isTop ? -48 : -40],
        className: 'map-tooltip',
        opacity: 0.96,
      });
      marker.addTo(layer);
    };

    if (cellSize > 0) {
      const groups = new Map();
      ranked.forEach((hospital) => {
        if (!Number.isFinite(hospital.lat) || !Number.isFinite(hospital.lng)) return;
        const point = map.project([hospital.lat, hospital.lng], zoom);
        const key = `${Math.floor(point.x / cellSize)}:${Math.floor(point.y / cellSize)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(hospital);
      });

      groups.forEach((group) => {
        if (group.length === 1) {
          addHospitalMarker(group[0]);
          return;
        }
        const latlngs = group.map((hospital) => [hospital.lat, hospital.lng]);
        const bounds = L.latLngBounds(latlngs);
        const center = bounds.getCenter();
        const count = group.length;
        const cluster = L.marker(center, {
          icon: clusterIcon(count),
          title: `${count} hospitals in this area`,
          alt: `${count} hospitals in this area. Activate to zoom in.`,
          keyboard: true,
          riseOnHover: true,
        });
        cluster.on('click', () => {
          map.fitBounds(bounds, {
            paddingTopLeft: [48, 72],
            paddingBottomRight: [48, 96],
            maxZoom: Math.min(16, map.getZoom() + 3),
          });
        });
        cluster.addTo(layer);
      });
    } else {
      ranked.forEach(addHospitalMarker);
    }

    const user = propsRef.current.query;
    if (user && Number.isFinite(user.lat) && Number.isFinite(user.lng)) {
      const userMarker = L.marker([user.lat, user.lng], {
        icon: L.divIcon({
          className: 'soteria-user-marker',
          html: '<div class="map-user-dot"><span></span></div>',
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        }),
        title: 'Your search location',
        interactive: false,
        zIndexOffset: 400,
      });
      userMarker.addTo(layer);
    }
  }, [hospitals, topId, query, zoomTick]);

  return (
    <div className="hospital-map">
      <div
        ref={containerRef}
        className="leaflet-map"
        role="region"
        aria-label={`Map of hospitals in the visible area. ${hospitals.length} loaded${demo ? ', demo hospitals only' : ''}. Use the list for full details.`}
      />

      <div className="map-overlays-top">
        {tileError ? (
          <div className="map-tile-warning" role="status">
            <WifiOff size={15} aria-hidden="true" />
            <span>Map tiles aren&apos;t loading. Check your connection — the list still works.</span>
          </div>
        ) : null}
        <div className="map-status-note" role="status" aria-live="polite">
          {loading ? (
            <LoaderCircle className="spin" size={14} aria-hidden="true" />
          ) : null}
          {loadError
            ? loadError
            : loading
              ? 'Loading hospitals in this area…'
              : `${hospitals.length} hospit${hospitals.length === 1 ? 'al' : 'als'} in view`}
        </div>
      </div>

      <div className="map-legend" aria-label="Map legend">
        <span>
          <i className="legend-dot legend-dot--available" aria-hidden="true" />
          Verified and available
        </span>
        <span>
          <i className="legend-dot legend-dot--unavailable" aria-hidden="true" />
          Verified and unavailable
        </span>
        <span>
          <i className="legend-dot legend-dot--unknown" aria-hidden="true" />
          Listed, availability unknown
        </span>
        {query ? (
          <span>
            <i className="legend-dot legend-dot--you" aria-hidden="true" />
            Search location
          </span>
        ) : null}
      </div>
    </div>
  );
}
