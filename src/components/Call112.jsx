import { useEffect, useState } from 'react';
import { Phone } from 'lucide-react';
import {
  COUNTRY_CHANGE_EVENT,
  FALLBACK_EMERGENCY_NUMBER,
  emergencyInfoForCountry,
  emergencyTelHref,
  getStoredCountryCode,
  primaryEmergencyNumber,
} from '../lib/emergency';

function currentNumber() {
  const info = emergencyInfoForCountry(getStoredCountryCode());
  if (info && info.numbers.length > 0) return primaryEmergencyNumber(info);
  return FALLBACK_EMERGENCY_NUMBER;
}

/** Always-visible emergency shortcut that follows the selected country. */
export default function Call112() {
  const [number, setNumber] = useState(currentNumber);

  useEffect(() => {
    const sync = () => setNumber(currentNumber());
    window.addEventListener(COUNTRY_CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(COUNTRY_CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const href = emergencyTelHref(number) || `tel:${FALLBACK_EMERGENCY_NUMBER}`;

  return (
    <a
      className="call112"
      href={href}
      aria-label={`Call ${number} for emergency services`}
    >
      <span className="call112__icon" aria-hidden="true">
        <Phone size={18} strokeWidth={2.4} />
      </span>
      <span className="call112__text">
        <span className="call112__hint">Emergency?</span>
        <span className="call112__label">Call {number}</span>
      </span>
    </a>
  );
}
