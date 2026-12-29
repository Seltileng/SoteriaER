export const ROLE_LABELS = {
  user: 'Patient',
  patient: 'Patient',
  doctor: 'Doctor',
  hospital: 'Hospital',
  staff: 'Hospital staff',
  admin: 'Platform admin',
};

export function normalizeRole(role) {
  return role || 'user';
}

export function roleLabel(role) {
  return ROLE_LABELS[normalizeRole(role)] || 'Patient';
}

export function dashboardPathFor(role) {
  switch (normalizeRole(role)) {
    case 'doctor':
      return '/doctor';
    case 'hospital':
      return '/hospital';
    case 'staff':
      return '/staff';
    case 'admin':
      return '/admin';
    case 'user':
    case 'patient':
    default:
      return '/patient';
  }
}

export const ACCOUNT_TYPES = [
  {
    id: 'patient',
    label: 'Patient',
    eyebrow: 'Patient account',
    title: 'Book a doctor for a virtual consultation',
    description: 'Search verified doctors, book a time, and manage your consultations.',
  },
  {
    id: 'doctor',
    label: 'Doctor',
    eyebrow: 'Doctor account',
    title: 'Offer virtual consultations',
    description: 'Upload your credentials for verification, set availability and manage bookings.',
  },
  {
    id: 'hospital',
    label: 'Hospital',
    eyebrow: 'Hospital account',
    title: 'Manage your hospital and doctors',
    description: 'Register your hospital for verification and invite your doctors.',
  },
];

export const LOGIN_TYPES = [
  ...ACCOUNT_TYPES,
  {
    id: 'staff',
    label: 'Staff / Admin',
    eyebrow: 'Staff / platform admin',
    title: 'Hospital operations and platform administration',
    description: 'For existing hospital staff accounts and Soteria platform administrators.',
  },
];

export function accountTypeFromRole(role) {
  switch (normalizeRole(role)) {
    case 'doctor':
      return 'doctor';
    case 'hospital':
    case 'staff':
      return 'staff';
    case 'admin':
      return 'staff';
    default:
      return 'patient';
  }
}

/** Roles accepted for an account-type login tab. */
export function rolesForLoginType(type) {
  if (type === 'doctor') return ['doctor'];
  if (type === 'hospital') return ['hospital', 'staff'];
  if (type === 'staff') return ['staff', 'admin', 'hospital'];
  return ['user', 'patient'];
}

export function isRoleAllowed(role, allowed = []) {
  if (!allowed || allowed.length === 0) return true;
  const current = normalizeRole(role);
  if (allowed.includes(current)) return true;
  if (current === 'patient' && allowed.includes('user')) return true;
  if (current === 'user' && allowed.includes('patient')) return true;
  return false;
}
