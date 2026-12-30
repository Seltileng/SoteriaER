import { Link } from 'react-router-dom';
import { ArrowLeft, PhoneCall, SearchX } from 'lucide-react';
import SiteHeader from '../components/SiteHeader';
import {
  FALLBACK_EMERGENCY_NUMBER,
  emergencyInfoForCountry,
  emergencyTelHref,
  getStoredCountryCode,
  primaryEmergencyNumber,
} from '../lib/emergency';

export default function NotFound() {
  const info = emergencyInfoForCountry(getStoredCountryCode());
  const number =
    info && info.numbers.length > 0
      ? primaryEmergencyNumber(info)
      : FALLBACK_EMERGENCY_NUMBER;
  return (
    <div className="notfound-page">
      <SiteHeader theme="light" />
      <main className="container notfound-main">
        <span className="notfound-page__icon" aria-hidden="true">
          <SearchX size={30} />
        </span>
        <p className="eyebrow">Page not found</p>
        <h1>That page took a wrong turn.</h1>
        <p className="notfound-page__lead">
          The link may be old or typed incorrectly. You can still find nearby
          emergency care or call your local emergency number right away.
        </p>
        <div className="notfound-page__actions">
          <Link to="/" className="btn btn--primary btn--large">
            <ArrowLeft size={18} aria-hidden="true" />
            Find nearby hospitals
          </Link>
          <a href={emergencyTelHref(number)} className="btn btn--danger btn--large">
            <PhoneCall size={18} aria-hidden="true" />
            Call {number}
          </a>
        </div>
        <p className="notfound-page__staff">
          Hospital staff? <Link to="/login">Go to staff login</Link>
        </p>
      </main>
    </div>
  );
}
