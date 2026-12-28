import { Link } from 'react-router-dom';

export default function Logo({ to = '/', className = '' }) {
  return (
    <Link to={to} className={`logo ${className}`.trim()} aria-label="SoteriaER home">
      <span className="logo__mark" aria-hidden="true">
        <img src="/soteriaer-app-icon.svg" alt="" />
      </span>
      <span className="logo__word">
        Soteria<span className="logo__er">ER</span>
      </span>
    </Link>
  );
}
