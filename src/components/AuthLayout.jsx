import { Link } from 'react-router-dom';
import { ArrowLeft, Info } from 'lucide-react';
import Logo from './Logo';
import Call112 from './Call112';

/** Shared shell for the email-auth pages (sign up, check email, reset…). */
export default function AuthLayout({ eyebrow, title, description, children, footer }) {
  return (
    <div className="login-page">
      <div className="login-shell">
        <aside className="login-story">
          <div className="login-story__rings" aria-hidden="true" />
          <div className="login-story__inner">
            <Logo />
            <div className="login-story__copy">
              <p className="login-story__eyebrow">SoteriaER account</p>
              <h1>Find a hospital that can take them. Now.</h1>
              <p className="login-story__lead">
                Emergency search, the call button and alerts work without an
                account. Sign in only when you need your profile or hospital tools.
              </p>
            </div>
            <div className="login-story__note">
              <Info size={17} aria-hidden="true" />
              <p>
                An alert is a heads-up, not a bed reservation. In a real
                emergency, call your local emergency number.
              </p>
            </div>
          </div>
        </aside>

        <main className="login-main">
          <div className="login-main__inner">
            <Link to="/" className="login-back">
              <ArrowLeft size={16} aria-hidden="true" />
              Back to public search
            </Link>

            <div className="login-card">
              <div className="login-card__head">
                {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
                <h2>{title}</h2>
                {description ? <p>{description}</p> : null}
              </div>
              {children}
            </div>

            {footer ? <p className="login-help">{footer}</p> : null}
          </div>
        </main>
      </div>
      <Call112 />
    </div>
  );
}
