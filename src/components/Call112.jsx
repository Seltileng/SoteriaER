import { Phone } from 'lucide-react';
import { EMERGENCY_HREF, EMERGENCY_NUMBER } from '../lib/config';

/** Always-visible emergency shortcut for every public page. */
export default function Call112() {
  return (
    <a
      className="call112"
      href={EMERGENCY_HREF}
      aria-label={`Call ${EMERGENCY_NUMBER} for emergency services`}
    >
      <span className="call112__icon" aria-hidden="true">
        <Phone size={18} strokeWidth={2.4} />
      </span>
      <span className="call112__text">
        <span className="call112__hint">Emergency?</span>
        <span className="call112__label">Call {EMERGENCY_NUMBER}</span>
      </span>
    </a>
  );
}
