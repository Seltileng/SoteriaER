import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  AVAILABILITY_LABEL,
  availabilityOf,
  rankHospitals,
} from '../lib/hospitals';
import { formatDistance, telHref } from '../lib/format';

const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const WORLD_CENTER = [20, 0];
const WORLD_ZOOM = 2;

function markerHtml(availability, isTop) {
  return `<div class="map-pin map-pin--${availability}${isTop ? ' map-pin--top' : ''}">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z"/></svg>
  </div>`;
}

function buildPopup(hospital, availability) {
  const root = document.createElement('div');
  root.className = 'map-popup';

  const status = document.createElement('span');
  status.className = `map-popup__status map-popup__status--${availability}`;
  status.textContent =
    AVAILABILITY_LABEL[availability] +
    (hospital.accepting && hospital.stale ? ' · call ahead' : '');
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

  const meta = document.createElement('span');
  meta.className = 'map-popup__meta';
  meta.textContent = `${formatDistance(hospital.distanceKm)} away`;
  root.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'map-popup__actions';

  const callHref = hospital.isDemo ? '' : telHref(hospital.phone);
  if (callHref) {
    const call = document.createElement('a');
    call.className = 'map-popup__call';
    call.href = callHref;
    call.textContent = 'Call';
    actions.appendChild(call);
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

export default function HospitalMap({
  hospitals,
  userLocation,
  topId,
  onSelect,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tilesRef = useRef(null);
  const markersRef = useRef(null);
  const onSelectRef = useRef(onSelect);
  const online = useOnlineStatus();
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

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
    map.setView(WORLD_CENTER, WORLD_ZOOM);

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

    let resizeObserver;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => map.invalidateSize());
      resizeObserver.observe(container);
    }
    const frame = window.requestAnimationFrame(() => map.invalidateSize());

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      tilesRef.current = null;
      markersRef.current = null;
    };
  }, []);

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
      if (map && center && Number.isFinite(zoom)) map.setView(center, zoom, { animate: false });
    }
  }, [online]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const ranked = rankHospitals(hospitals);
    const points = [];

    ranked.forEach((hospital) => {
      if (!Number.isFinite(hospital.lat) || !Number.isFinite(hospital.lng)) return;
      const availability = availabilityOf(hospital);
      const isTop = hospital.id === topId;

      const marker = L.marker([hospital.lat, hospital.lng], {
        icon: L.divIcon({
          className: 'soteria-marker',
          html: markerHtml(availability, isTop),
          iconSize: isTop ? [44, 52] : [36, 44],
          iconAnchor: isTop ? [22, 50] : [18, 42],
          popupAnchor: [0, isTop ? -46 : -38],
        }),
        title: hospital.name,
        keyboard: true,
        riseOnHover: true,
        zIndexOffset: isTop ? 600 : 0,
      });

      const popup = buildPopup(hospital, availability);
      popup
        .querySelector('.map-popup__details')
        ?.addEventListener('click', () => {
          map.closePopup();
          onSelectRef.current?.(hospital.id);
        });
      marker.bindPopup(popup, {
        className: 'soteria-popup',
        maxWidth: 260,
        minWidth: 210,
        closeButton: true,
        autoPanPadding: [24, 24],
      });
      marker.addTo(layer);
      points.push([hospital.lat, hospital.lng]);
    });

    if (
      userLocation &&
      Number.isFinite(userLocation.lat) &&
      Number.isFinite(userLocation.lng)
    ) {
      const userMarker = L.marker([userLocation.lat, userLocation.lng], {
        icon: L.divIcon({
          className: 'soteria-user-marker',
          html: '<div class="map-user-dot"><span></span></div>',
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        }),
        title: 'Your location',
        interactive: false,
        zIndexOffset: 400,
      });
      userMarker.addTo(layer);
      points.push([userLocation.lat, userLocation.lng]);
    }

    if (points.length === 0) {
      map.setView(WORLD_CENTER, WORLD_ZOOM);
    } else if (points.length === 1) {
      map.setView(points[0], 11);
    } else {
      map.fitBounds(L.latLngBounds(points), {
        paddingTopLeft: [44, 70],
        paddingBottomRight: [44, 90],
        maxZoom: 14,
      });
    }

    window.requestAnimationFrame(() => map.invalidateSize());
  }, [hospitals, topId, userLocation]);

  return (
    <div className="hospital-map">
      <div
        ref={containerRef}
        className="leaflet-map"
        role="region"
        aria-label={`Map of ${hospitals.length} nearby ${hospitals.some((h) => h.isDemo) ? 'demo ' : ''}hospitals. Use the list for full details.`}
      />

      <div className="map-overlays-top">
        {tileError ? (
          <div className="map-tile-warning" role="status">
            <WifiOff size={15} aria-hidden="true" />
            <span>Map tiles aren't loading. Check your connection — the list still works.</span>
          </div>
        ) : null}
      </div>

      <div className="map-legend" aria-label="Map legend">
        <span>
          <i className="legend-dot legend-dot--accepting" aria-hidden="true" />
          Accepting
        </span>
        <span>
          <i className="legend-dot legend-dot--unconfirmed" aria-hidden="true" />
          Unconfirmed
        </span>
        <span>
          <i className="legend-dot legend-dot--closed" aria-hidden="true" />
          Not accepting
        </span>
        {userLocation ? (
          <span>
            <i className="legend-dot legend-dot--you" aria-hidden="true" />
            You
          </span>
        ) : null}
      </div>
    </div>
  );
}
