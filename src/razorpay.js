// Minimal Razorpay REST client: just the two endpoints this CLI needs.
// `fetch` is injectable so tests never touch the network.

export const API_BASE = 'https://api.razorpay.com/v1';
const PAGE_SIZE = 100;

/**
 * @typedef {object} Credentials
 * @property {string} keyId
 * @property {string} keySecret
 */

/**
 * @typedef {object} Payment
 * @property {string} id
 * @property {number} amount        minor units
 * @property {string} currency
 * @property {string} status
 * @property {string} [method]
 * @property {string | null} [description]
 * @property {number} created_at    unix seconds
 * @property {Record<string, unknown> | unknown[]} [notes]
 */

export class RazorpayError extends Error {
  /**
   * @param {string} message
   * @param {number} status
   */
  constructor(message, status) {
    super(message);
    this.name = 'RazorpayError';
    this.status = status;
  }
}

/**
 * Read credentials from an environment object. Never logs them.
 * @param {Record<string, string | undefined>} env
 * @returns {Credentials}
 */
export function credentialsFromEnv(env) {
  const keyId = env.RAZORPAY_KEY_ID?.trim();
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) {
    throw new Error('set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in the environment');
  }
  return { keyId, keySecret };
}

/**
 * "live", "test" or "unknown", from the key id prefix.
 * @param {string} keyId
 * @returns {'live' | 'test' | 'unknown'}
 */
export function keyMode(keyId) {
  const match = /^rzp_(live|test)_/.exec(keyId);
  return match ? /** @type {'live' | 'test'} */ (match[1]) : 'unknown';
}

/**
 * @param {Credentials} creds
 * @param {{ fetch?: typeof fetch, baseUrl?: string }} [options]
 */
export function createClient(creds, options = {}) {
  const doFetch = options.fetch ?? globalThis.fetch;
  const baseUrl = options.baseUrl ?? API_BASE;
  const authorization = 'Basic ' + Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');

  /**
   * @param {string} path
   * @param {RequestInit} [init]
   * @returns {Promise<any>}
   */
  async function request(path, init = {}) {
    const res = await doFetch(`${baseUrl}${path}`, {
      ...init,
      headers: { Authorization: authorization, 'Content-Type': 'application/json', ...init.headers },
    });
    let body;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }
    if (!res.ok) {
      const detail = body?.error?.description ?? `HTTP ${res.status}`;
      throw new RazorpayError(`Razorpay API error: ${detail}`, res.status);
    }
    return body;
  }

  return {
    /**
     * POST /payment_links
     * @param {Record<string, unknown>} payload
     * @returns {Promise<{ id: string, short_url: string, amount: number, currency: string }>}
     */
    createPaymentLink(payload) {
      return request('/payment_links', { method: 'POST', body: JSON.stringify(payload) });
    },

    /**
     * GET /payments from `from` (unix seconds), following pagination.
     * @param {{ from: number, to?: number }} range
     * @returns {Promise<Payment[]>}
     */
    async listPayments(range) {
      /** @type {Payment[]} */
      const all = [];
      for (let skip = 0; ; skip += PAGE_SIZE) {
        const params = new URLSearchParams({ from: String(range.from), count: String(PAGE_SIZE), skip: String(skip) });
        if (range.to !== undefined) params.set('to', String(range.to));
        const page = await request(`/payments?${params}`);
        const items = Array.isArray(page?.items) ? page.items : [];
        all.push(...items);
        if (items.length < PAGE_SIZE) return all;
      }
    },
  };
}
