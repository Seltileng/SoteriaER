import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import Logo from './Logo';

export default function SiteHeader({ theme = 'dark' }) {
  return (
    <header className={`site-header site-header--${theme}`}>
      <div className="container site-header__inner">
        <Logo />
        <nav className="site-header__nav" aria-label="Primary">
          <Link className="site-header__login" to="/login">
            <span>Staff login</span>
            <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
          </Link>
        </nav>
      </div>
    </header>
  );
}
