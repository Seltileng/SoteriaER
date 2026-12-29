import { createHmac, timingSafeEqual } from 'node:crypto';

import { HttpError } from './lib.js';

/**
 * Paystack provider (server only). Amounts are integer minor units
 * (kobo for NGN, cents for USD). Never trust client-side payment status.
 */
export function createPaystackProvider({
  secretKey,
  callbackUrl = '',
  baseUrl = 'https://api.paystack.co',
  fetchImpl = fetch,
} = {}) {
  function requireKey() {
    if (!secretKey) {
      throw new HttpError(
        503,
        'Payments are not configured yet. Add PAYSTACK_SECRET_KEY on the server.',
      );
    }
  }

  async function call(path, options = {}) {
    requireKey();
    let response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(options.headers || {}),
        },
      });
    } catch {
      throw new HttpError(503, 'The payment provider is unreachable. Please try again.');
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.status === false) {
      throw new HttpError(502, payload?.message || 'The payment provider rejected that request.');
    }
    return payload.data;
  }

  return {
    name: 'paystack',
    configured: Boolean(secretKey),

    async initialize({ email, amountMinor, currency, reference, metadata }) {
      const data = await call('/transaction/initialize', {
        method: 'POST',
        body: JSON.stringify({
          email,
          amount: amountMinor,
          currency,
          reference,
          callback_url: callbackUrl || undefined,
          metadata,
        }),
      });
      return {
        authorizationUrl: data.authorization_url,
        accessCode: data.access_code,
        reference: data.reference || reference,
      };
    },

    async verify(reference) {
      const data = await call(`/transaction/verify/${encodeURIComponent(reference)}`);
      return {
        status: data.status,
        amount: Number(data.amount),
        currency: data.currency,
        reference: data.reference,
        metadata: data.metadata || {},
        paidAt: data.paid_at || null,
      };
    },

    async refund({ reference, amountMinor, reason }) {
      const data = await call('/refund', {
        method: 'POST',
        body: JSON.stringify({
          transaction: reference,
          amount: amountMinor,
          merchant_note: reason,
        }),
      });
      return { id: data.id ? String(data.id) : null, status: data.status || 'processed' };
    },

    verifyWebhook(rawBody, signature) {
      requireKey();
      if (!rawBody || !signature) return null;
      const expected = createHmac('sha512', secretKey).update(rawBody).digest('hex');
      const a = Buffer.from(expected);
      const b = Buffer.from(String(signature));
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        throw new HttpError(401, 'Invalid webhook signature.');
      }
      try {
        return JSON.parse(rawBody.toString('utf8'));
      } catch {
        throw new HttpError(400, 'Invalid webhook payload.');
      }
    },
  };
}
