import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import { dashboardPathFor, roleLabel } from '../lib/roles';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';
import { useAuth } from '../context/AuthContext';

export default function AppHeader() {
  const { user, role, signOut } = useAuth();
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

        <nav className="app-nav" aria-label="Account navigation">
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
          {role === 'hospital' ? (
            <>
              <NavLink
                to="/hospital"
                end
                className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
              >
                <Building2 size={17} aria-hidden="true" />
                Hospital
              </NavLink>
              <NavLink
                to="/staff"
                end
                className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
              >
                <LayoutDashboard size={17} aria-hidden="true" />
                Emergency status
              </NavLink>
            </>
          ) : null}
          {role === 'doctor' ? (
            <NavLink
              to="/doctor"
              className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
            >
              <Stethoscope size={17} aria-hidden="true" />
              Doctor dashboard
            </NavLink>
          ) : null}
          {role === 'user' || role === 'patient' || !role ? (
            <NavLink
              to="/patient"
              className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
            >
              <LayoutDashboard size={17} aria-hidden="true" />
              Find a doctor
            </NavLink>
          ) : null}
          {role === 'admin' ? (
            <>
              <NavLink
                to="/admin"
                end
                className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
              >
                <ShieldCheck size={17} aria-hidden="true" />
                Hospitals
              </NavLink>
              <NavLink
                to="/admin/platform"
                className={({ isActive }) => `app-nav__link${isActive ? ' is-active' : ''}`}
              >
                <ShieldCheck size={17} aria-hidden="true" />
                Platform
              </NavLink>
            </>
          ) : null}
          <Link to="/" className="app-nav__link app-nav__link--public">
            Public site
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </nav>

        <div className="app-header__account">
          <ThemeToggle />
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
                  <span>{user?.email} · {roleLabel(role)}</span>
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
                {role !== 'user' && role !== 'patient' ? (
                  <Link
                    to={dashboardPathFor(role)}
                    className="account-menu__item"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                  >
                    <LayoutDashboard size={16} aria-hidden="true" />
                    {roleLabel(role)} dashboard
                  </Link>
                ) : null}
                {role === 'hospital' || role === 'staff' || role === 'admin' ? (
                  <Link
                    to="/staff"
                    className="account-menu__item"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                  >
                    <LayoutDashboard size={16} aria-hidden="true" />
                    Emergency status
                  </Link>
                ) : null}
                {role === 'admin' ? (
                  <>
                    <Link
                      to="/admin"
                      className="account-menu__item"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                    >
                      <ShieldCheck size={16} aria-hidden="true" />
                      Hospital network
                    </Link>
                    <Link
                      to="/admin/platform"
                      className="account-menu__item"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                    >
                      <ShieldCheck size={16} aria-hidden="true" />
                      Platform admin
                    </Link>
                  </>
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
