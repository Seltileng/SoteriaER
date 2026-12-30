import { useId } from 'react';
import {
  BadgeCheck,
  BedDouble,
  BellRing,
  Check,
  Clock3,
  Droplet,
  MapPin,
  Navigation,
  PhoneCall,
  ShieldAlert,
  Wind,
} from 'lucide-react';
import {
  AVAILABILITY_LABEL,
  availabilityOf,
} from '../lib/hospitals';
import {
  directionsUrl,
  formatDistance,
  formatRelativeTime,
  telHref,
} from '../lib/format';

const CAPABILITIES = [
  { key: 'beds', label: 'Beds', Icon: BedDouble },
  { key: 'oxygen', label: 'Oxygen', Icon: Wind },
  { key: 'blood', label: 'Blood', Icon: Droplet },
];

export default function HospitalCard({
  hospital,
  rank,
  isTop = false,
  origin = null,
  alerted = false,
  onAlert,
}) {
  const headingId = useId();
  const availability = availabilityOf(hospital);
  const isUnknown = availability === 'unknown';
  const isDemo = Boolean(hospital.isDemo);
  const phoneHref = isDemo ? '' : telHref(hospital.phone || hospital.emergencyNumber);
  const address = [hospital.state, hospital.country].filter(Boolean).join(', ');
  const updatedLabel = isUnknown
    ? `Listed ${formatRelativeTime(hospital.updatedAt)}`
    : hospital.updatedAt
      ? `${hospital.stale ? 'Last confirmed' : 'Updated'} ${formatRelativeTime(hospital.updatedAt)}`
      : 'Update time unknown';

  return (
    <article
      id={`hospital-option-${hospital.id}`}
      className={`hospital-card hospital-card--${availability}${isTop ? ' hospital-card--top' : ''}`}
      aria-labelledby={headingId}
      tabIndex={-1}
    >
      <div className="hospital-card__top">
        <div className="hospital-card__flags">
          <span className="rank-tag">#{rank}</span>
          <span className={`status-pill status-pill--${availability}`}>
            <span className="status-pill__dot" aria-hidden="true" />
            {AVAILABILITY_LABEL[availability]}
          </span>
        </div>
        <div className="hospital-card__distance">
          <strong>{formatDistance(hospital.distanceKm)}</strong>
          <span>away</span>
        </div>
      </div>

      {isTop ? (
        <p className="top-flag">
          {availability === 'accepting'
            ? 'Closest available option'
            : 'Closest option · unconfirmed'}
        </p>
      ) : null}

      <div className="hospital-card__identity">
        <h3 id={headingId}>{hospital.name}</h3>
        <div className="hospital-card__meta">
          {isDemo ? (
            <span className="demo-tag">
              <ShieldAlert size={15} aria-hidden="true" />
              Demo, not a real hospital
            </span>
          ) : hospital.verified ? (
            <span className="verified-tag">
              <BadgeCheck size={15} aria-hidden="true" />
              Verified listing
            </span>
          ) : (
            <span className="unverified-tag">
              <ShieldAlert size={15} aria-hidden="true" />
              Listed, availability unknown
            </span>
          )}
        </div>
        {address ? (
          <p className="hospital-card__address">
            <MapPin size={14} aria-hidden="true" />
            <span>{address}</span>
          </p>
        ) : null}
        {!isDemo && hospital.emergencyNumber ? (
          <p className="hospital-card__emergency">
            Emergency number: {hospital.emergencyNumber}
          </p>
        ) : null}
      </div>

      {isDemo ? (
        <p className="demo-card-note" role="note">
          Sample test data only. Phone calls and directions are disabled; alerts
          stay inside demo data and never reach real people.
        </p>
      ) : null}

      <div className="capability-grid" role="group" aria-label="Reported capacity">
        {CAPABILITIES.map(({ key, label, Icon }) => {
          const available = Boolean(hospital[key]);
          return (
            <div
              key={key}
              className={`capability-tile ${
                isUnknown
                  ? 'is-unknown'
                  : available
                    ? 'is-available'
                    : 'is-unavailable'
              }`}
            >
              <div className="capability-tile__head">
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </div>
              <div className="capability-tile__value">
                {isUnknown ? 'Unknown' : available ? 'Available' : 'Unavailable'}
              </div>
            </div>
          );
        })}
      </div>

      <p className={`hospital-card__updated${!isUnknown && hospital.stale ? ' is-stale' : ''}`}>
        <Clock3 size={15} aria-hidden="true" />
        <span>
          {updatedLabel}
          {!isUnknown && hospital.stale ? ' · call ahead to confirm' : ''}
        </span>
      </p>

      <div className="hospital-card__actions">
        {isDemo ? (
          <button type="button" className="btn btn--call" disabled title="Disabled for demo hospitals">
            <PhoneCall size={17} aria-hidden="true" />
            Call
          </button>
        ) : phoneHref ? (
          <a
            className="btn btn--call"
            href={phoneHref}
            aria-label={`Call ${hospital.name}`}
          >
            <PhoneCall size={17} aria-hidden="true" />
            Call
          </a>
        ) : (
          <button type="button" className="btn btn--call" disabled>
            <PhoneCall size={17} aria-hidden="true" />
            Call
          </button>
        )}

        {isDemo ? (
          <button type="button" className="btn btn--outline" disabled title="Disabled for demo hospitals">
            <Navigation size={17} aria-hidden="true" />
            Directions
          </button>
        ) : (
          <a
            className="btn btn--outline"
            href={directionsUrl(hospital, origin)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Navigation size={17} aria-hidden="true" />
            Directions
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}

        <button
          type="button"
          className={`btn ${alerted ? 'btn--alert-sent' : 'btn--alert'}`}
          onClick={() => onAlert?.(hospital)}
          disabled={alerted || !hospital.verified}
          title={
            !hospital.verified
              ? 'Alerts are disabled for unverified listings'
              : undefined
          }
          aria-label={
            !hospital.verified
              ? `Alerts are unavailable for unverified listing ${hospital.name}`
              : alerted
                ? `Alert already sent to ${hospital.name}`
                : `Alert hospital: ${hospital.name}`
          }
        >
          {alerted ? (
            <Check size={17} strokeWidth={2.6} aria-hidden="true" />
          ) : (
            <BellRing size={17} aria-hidden="true" />
          )}
          {!hospital.verified
            ? 'Alert unavailable'
            : alerted
              ? 'Alert sent'
              : 'Alert hospital'}
        </button>
      </div>
    </article>
  );
}
