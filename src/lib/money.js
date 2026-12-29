const CURRENCY_LOCALE = {
  NGN: 'en-NG',
  USD: 'en-US',
};

/** Format an integer minor-unit amount (kobo/cents) as a currency string. */
export function formatMinor(amountMinor, currency = 'NGN') {
  const minor = Number(amountMinor || 0);
  const code = String(currency || 'NGN').toUpperCase();
  const value = minor / 100;
  try {
    return new Intl.NumberFormat(CURRENCY_LOCALE[code] || 'en-NG', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${code} ${value.toFixed(2)}`;
  }
}

export function formatCurrencyMap(map) {
  const entries = Object.entries(map || {}).filter(([, value]) => Number(value) > 0);
  if (entries.length === 0) return '—';
  return entries.map(([currency, amount]) => formatMinor(amount, currency)).join(' + ');
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function statusLabel(status) {
  const labels = {
    pending_payment: 'Awaiting payment',
    confirmed: 'Confirmed',
    cancelled: 'Cancelled',
    completed: 'Completed',
    pending: 'Pending review',
    approved: 'Approved',
    rejected: 'Rejected',
    paid: 'Paid',
    refunded: 'Refunded',
    not_required: 'Free (emergency)',
    failed: 'Failed',
  };
  return labels[status] || status || '—';
}

export function toDateTimeLocal(msFromNow) {
  const date = new Date(Date.now() + msFromNow);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
