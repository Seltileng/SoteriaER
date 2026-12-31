import { Link } from 'react-router-dom';

export default function Logo({ to = '/', className = '' }) {
  return (
    <Link to={to} className={`logo ${className}`.trim()} aria-label="SoteriaER home">
      <span className="logo__mark">
        <img src="/soteriaer-app-icon.svg" alt="SoteriaER" width="36" height="36" />
      </span>
      <span className="logo__word">
        Soteria<span className="logo__er">ER</span>
      </span>
    </Link>
  );
}
