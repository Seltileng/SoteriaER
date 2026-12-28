import { Link } from 'react-router-dom';

export default function Logo({ to = '/', className = '' }) {
  return (
    <Link to={to} className={`logo ${className}`.trim()} aria-label="SoteriaER home">
      <span className="logo__mark" aria-hidden="true">
        <svg viewBox="0 0 36 36" focusable="false">
          <rect width="36" height="36" rx="11" fill="#F7F6EF" />
          <path
            d="M15.1 7.4h5.8v7.7h7.7v5.8h-7.7v7.7h-5.8v-7.7H7.4v-5.8h7.7z"
            fill="#0E3B32"
          />
          <circle cx="28.6" cy="28.4" r="3.1" fill="#E5523A" />
        </svg>
      </span>
      <span className="logo__word">
        Soteria<span className="logo__er">ER</span>
      </span>
    </Link>
  );
}
