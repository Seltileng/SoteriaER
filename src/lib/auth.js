export const PASSWORD_MIN_LENGTH = 8;

/**
 * Matches Supabase Dashboard → Authentication → OTP settings (Email OTP length)
 * and the 10-minute expiry configured there. Keep in sync with supabase/AUTH_SETUP.md.
 */
export const EMAIL_OTP_LENGTH = 6;
export const EMAIL_OTP_EXPIRY_MINUTES = 10;
export const RESEND_COOLDOWN_SECONDS = 60;

/** Plain messages only — never surface raw Supabase/network wording. */
export function authErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const message = String(error?.message || '');
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'Email or password is incorrect.';
  if (lower.includes('email not confirmed')) {
    return 'Confirm your email first — check your inbox for the confirmation code or link.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'An account with this email already exists. Try logging in instead.';
  }
  if (lower.includes('password should be') || lower.includes('weak password')) {
    return `Your password is too weak. Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return 'Enter a valid email address.';
  }
  if (lower.includes('rate limit') || lower.includes('too many') || lower.includes('over_email_send_rate_limit')) {
    return 'Too many attempts. Wait a minute and try again.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('fetch')) {
    return "Can't reach the sign-in service. Check your connection and try again.";
  }
  if (lower.includes('token has expired') || lower.includes('token expired') || lower.includes('invalid token')) {
    return 'This code or link has expired or is invalid. Request a new one.';
  }
  if (lower.includes('same password') || lower.includes('new password should be different')) {
    return 'Choose a password that is different from your old one.';
  }
  if (lower.includes('session')) return 'Your session has expired. Please sign in again.';
  return message && message.length < 140 ? message : fallback;
}

/** Plain, non-enumerating message for any OTP verification failure. */
export function otpErrorMessage(error) {
  const message = String(error?.message || '').toLowerCase();
  if (message.includes('rate limit') || message.includes('too many')) {
    return 'Too many attempts. Wait a minute and try again.';
  }
  if (message.includes('failed to fetch') || message.includes('network')) {
    return "Can't reach the sign-in service. Check your connection and try again.";
  }
  return 'That code is incorrect or has expired. Request a new one.';
}
