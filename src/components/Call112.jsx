import { Phone } from 'lucide-react';

/** Always-visible emergency shortcut for every public page. */
export default function Call112() {
  return (
    <a className="call112" href="tel:112" aria-label="Call 112 for emergency services">
      <span className="call112__icon" aria-hidden="true">
        <Phone size={18} strokeWidth={2.4} />
      </span>
      <span className="call112__text">
        <span className="call112__hint">Emergency?</span>
        <span className="call112__label">Call 112</span>
      </span>
    </a>
  );
}
