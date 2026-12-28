import { LoaderCircle } from 'lucide-react';
import Logo from './Logo';

export default function FullPageLoader({ label = 'Loading…' }) {
  return (
    <div className="full-loader" role="status" aria-live="polite">
      <Logo />
      <div className="full-loader__status">
        <LoaderCircle className="spin" size={20} aria-hidden="true" />
        <span>{label}</span>
      </div>
    </div>
  );
}

export function HospitalListSkeleton({ count = 3 }) {
  return (
    <div className="skeleton-list" role="status" aria-live="polite">
      <span className="sr-only">Loading nearby hospitals…</span>
      {Array.from({ length: count }).map((_, index) => (
        <div className="skeleton-card" key={index} aria-hidden="true">
          <div className="skeleton-card__top">
            <span className="skeleton skeleton--pill" />
            <span className="skeleton skeleton--distance" />
          </div>
          <span className="skeleton skeleton--title" />
          <span className="skeleton skeleton--subtitle" />
          <div className="skeleton-card__tiles">
            <span className="skeleton skeleton--tile" />
            <span className="skeleton skeleton--tile" />
            <span className="skeleton skeleton--tile" />
          </div>
          <span className="skeleton skeleton--line" />
          <div className="skeleton-card__actions">
            <span className="skeleton skeleton--button" />
            <span className="skeleton skeleton--button" />
            <span className="skeleton skeleton--button-wide" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MapSkeleton({ label = 'Loading map…' }) {
  return (
    <div className="map-skeleton" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <span className="map-skeleton__pin map-skeleton__pin--one" aria-hidden="true" />
      <span className="map-skeleton__pin map-skeleton__pin--two" aria-hidden="true" />
      <span className="map-skeleton__pin map-skeleton__pin--three" aria-hidden="true" />
      <span className="map-skeleton__caption" aria-hidden="true">
        Loading map…
      </span>
    </div>
  );
}
