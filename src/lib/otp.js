import { RESEND_COOLDOWN_SECONDS } from './auth';

/** Shared 60-second resend cooldown keyed by purpose + email. */
export function codeCooldownKey(purpose, email) {
  return `soteriaer_code_cooldown_${purpose}_${String(email || '').trim().toLowerCase()}`;
}

export function readCodeCooldown(key) {
  try {
    const until = Number(window.sessionStorage.getItem(key) || 0);
    return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
  } catch {
    return 0;
  }
}

export function startCodeCooldown(key, seconds = RESEND_COOLDOWN_SECONDS) {
  try {
    window.sessionStorage.setItem(key, String(Date.now() + seconds * 1000));
  } catch {
    // In-memory countdown still applies for this visit.
  }
  return seconds;
}
