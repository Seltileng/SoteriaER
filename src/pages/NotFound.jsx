import { Link } from 'react-router-dom';
import { ArrowLeft, PhoneCall, SearchX } from 'lucide-react';
import SiteHeader from '../components/SiteHeader';

export default function NotFound() {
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
          emergency care or call 112 right away.
        </p>
        <div className="notfound-page__actions">
          <Link to="/" className="btn btn--primary btn--large">
            <ArrowLeft size={18} aria-hidden="true" />
            Find nearby hospitals
          </Link>
          <a href="tel:112" className="btn btn--danger btn--large">
            <PhoneCall size={18} aria-hidden="true" />
            Call 112
          </a>
        </div>
        <p className="notfound-page__staff">
          Hospital staff? <Link to="/login">Go to staff login</Link>
        </p>
      </main>
    </div>
  );
}
