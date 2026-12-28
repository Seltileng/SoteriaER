import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';
import { useAuth } from '../context/AuthContext';

export default function AppHeader() {
  const { user, demoMode, signOut } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      navigate('/', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <header className="app-header">
      <div className="container app-header__inner">
        <Logo />

        <nav className="app-nav" aria-label="Staff navigation">
          <NavLink
            to="/staff"
            end
            className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
          >
            <LayoutDashboard size={17} aria-hidden="true" />
            Dashboard
          </NavLink>
          <NavLink
            to="/admin"
            className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
          >
            <ShieldCheck size={17} aria-hidden="true" />
            Admin
          </NavLink>
          <Link to="/" className="app-nav__link app-nav__link--public">
            Public site
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </nav>

        <div className="app-header__account">
          <ThemeToggle />
          <span className="app-header__email" title={user?.email || ''}>
            {user?.email || 'Signed in'}
          </span>
          {demoMode && <span className="sample-chip">Sample</span>}
          <button
            type="button"
            className="btn btn--quiet btn--small"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            <LogOut size={16} aria-hidden="true" />
            <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
