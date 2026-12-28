import { Link } from 'react-router-dom';

export default function Logo({ to = '/', className = '' }) {
  return (
    <Link to={to} className={`logo ${className}`.trim()} aria-label="SoteriaER home">
      <span className="logo__mark" aria-hidden="true">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 96 96"
          role="img"
          aria-label="SoteriaER"
        >
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M48 86S20 61 20 38a28 28 0 0 1 56 0C76 61 48 86 48 86Z" />
            <path d="M48 27v22M37 38h22" />
          </g>
        </svg>
      </span>
      <span className="logo__word">
        Soteria<span className="logo__er">ER</span>
      </span>
    </Link>
  );
}
