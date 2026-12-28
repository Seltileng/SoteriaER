import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';

export default function SiteHeader({ theme = 'dark' }) {
  return (
    <header className={`site-header site-header--${theme}`}>
      <div className="container site-header__inner">
        <Logo />
        <nav className="site-header__nav" aria-label="Primary">
          <div className="site-header__actions">
            <ThemeToggle />
            <Link className="site-header__login" to="/login">
              <span>Staff login</span>
              <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
            </Link>
          </div>
        </nav>
      </div>
    </header>
  );
}
