import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';
import { useAuth } from '../context/AuthContext';

export default function AppHeader() {
  const { user, role, demoMode, signOut } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      navigate('/', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const displayName = user?.fullName || user?.user_metadata?.full_name || user?.email || 'Account';

  return (
    <header className="app-header">
      <div className="container app-header__inner">
        <Logo />

        <nav className="app-nav" aria-label="Staff navigation">
          {role === 'staff' || role === 'admin' ? (
            <NavLink
              to="/staff"
              end
              className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
            >
              <LayoutDashboard size={17} aria-hidden="true" />
              Dashboard
            </NavLink>
          ) : null}
          {role === 'admin' ? (
            <NavLink
              to="/admin"
              className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
            >
              <ShieldCheck size={17} aria-hidden="true" />
              Admin
            </NavLink>
          ) : null}
          <Link to="/" className="app-nav__link app-nav__link--public">
            Public site
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </nav>

        <div className="app-header__account">
          <ThemeToggle />
          {demoMode && <span className="sample-chip">Sample</span>}
          <div className="account-menu" ref={menuRef}>
            <button
              type="button"
              className="account-menu__button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <UserRound size={16} aria-hidden="true" />
              <span className="account-menu__label">{user?.email || 'Account'}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            {menuOpen ? (
              <div className="account-menu__panel" role="menu" aria-label="Account menu">
                <div className="account-menu__head">
                  <strong>{displayName}</strong>
                  <span>{user?.email} · {role || 'user'}</span>
                </div>
                <Link
                  to="/profile"
                  className="account-menu__item"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                >
                  <UserRound size={16} aria-hidden="true" />
                  Your profile
                </Link>
                {role === 'staff' || role === 'admin' ? (
                  <Link
                    to="/staff"
                    className="account-menu__item"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                  >
                    <LayoutDashboard size={16} aria-hidden="true" />
                    Staff dashboard
                  </Link>
                ) : null}
                {role === 'admin' ? (
                  <Link
                    to="/admin"
                    className="account-menu__item"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                  >
                    <ShieldCheck size={16} aria-hidden="true" />
                    Admin
                  </Link>
                ) : null}
                <button
                  type="button"
                  className="account-menu__item"
                  role="menuitem"
                  onClick={handleSignOut}
                  disabled={signingOut}
                >
                  <LogOut size={16} aria-hidden="true" />
                  <span>{signingOut ? 'Logging out…' : 'Log out'}</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
