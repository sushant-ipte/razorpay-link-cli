import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { main, buildLinkRequest } from '../src/cli.js';
import { credentialsFromEnv, keyMode } from '../src/razorpay.js';

const KEY_ID = 'rzp_test_FAKEKEYID000';
const KEY_SECRET = 'fake-secret-value';
const ENV = { RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: KEY_SECRET };

// Any accidental real network call fails the test run.
const realFetch = globalThis.fetch;
beforeEach(() => {
  globalThis.fetch = async () => {
    throw new Error('network access is not allowed in tests');
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

/**
 * A fake fetch that records calls and replies from a queue of responses.
 * @param {Array<{ status?: number, body: unknown }>} replies
 */
function mockFetch(replies) {
  const calls = [];
  const queue = [...replies];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const next = queue.shift();
    if (!next) throw new Error(`unexpected request to ${url}`);
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200 });
  };
  return { fn, calls };
}

function capture() {
  const out = [];
  const err = [];
  return { out, err, io: { out: (l) => out.push(l), err: (l) => err.push(l) } };
}

test('rzp link creates a link and prints the short url', async () => {
  const api = mockFetch([{ body: { id: 'plink_1', short_url: 'https://rzp.io/i/abc', amount: 49900, currency: 'INR' } }]);
  const { out, err, io } = capture();
  const code = await main(['link', '--amount', '499', '--desc', 'Consulting call'], { ...io, env: ENV, fetch: api.fn });

  assert.equal(code, 0, err.join('\n'));
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].url, 'https://api.razorpay.com/v1/payment_links');
  assert.equal(api.calls[0].init.method, 'POST');
  const sent = JSON.parse(api.calls[0].init.body);
  assert.deepEqual(sent, {
    amount: 49900,
    currency: 'INR',
    description: 'Consulting call',
    notify: { sms: false, email: false },
  });
  const expectedAuth = 'Basic ' + Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64');
  assert.equal(api.calls[0].init.headers.Authorization, expectedAuth);
  assert.match(out[0], /^https:\/\/rzp\.io\/i\/abc \(payer pays ₹499, id plink_1, test mode\)$/);
});

test('rzp link --pass-fee grosses up and explains the fee', async () => {
  const api = mockFetch([{ body: { id: 'plink_2', short_url: 'https://rzp.io/i/def' } }]);
  const { out, io } = capture();
  const code = await main(
    ['link', '--amount', '2999', '--desc', 'Workshop seat', '--pass-fee', '--gst-inclusive'],
    { ...io, env: ENV, fetch: api.fn },
  );
  assert.equal(code, 0);
  const sent = JSON.parse(api.calls[0].init.body);
  assert.equal(sent.amount, 307200);
  assert.equal(sent.description, 'Workshop seat (incl. GST) (incl. ₹73 payment processing fee)');
  assert.match(out[0], /payer pays ₹3072, you net about ₹2999/);
});

test('rzp link never prints the key secret', async () => {
  const api = mockFetch([{ body: { id: 'plink_3', short_url: 'https://rzp.io/i/ghi' } }]);
  const { out, err, io } = capture();
  await main(['link', '--amount', '10', '--desc', 'x', '--json'], { ...io, env: ENV, fetch: api.fn });
  assert.ok(![...out, ...err].join('\n').includes(KEY_SECRET));
});

test('buildLinkRequest sets customer, notify, ref and notes', () => {
  const { payload } = buildLinkRequest({
    amount: '100.50',
    desc: 'Order',
    email: 'buyer@example.com',
    phone: '+910000000000',
    name: 'Buyer',
    ref: 'ORDER-7',
    notes: '{"sku":"A1"}',
    currency: 'usd',
  });
  assert.deepEqual(payload, {
    amount: 10050,
    currency: 'USD',
    description: 'Order',
    notify: { sms: true, email: true },
    reference_id: 'ORDER-7',
    customer: { name: 'Buyer', email: 'buyer@example.com', contact: '+910000000000' },
    notes: { sku: 'A1' },
  });
});

test('buildLinkRequest validates options', () => {
  assert.throws(() => buildLinkRequest({ desc: 'x' }), /--amount is required/);
  assert.throws(() => buildLinkRequest({ amount: '10' }), /--desc is required/);
  assert.throws(() => buildLinkRequest({ amount: '0.50', desc: 'x' }), /at least 1/);
  assert.throws(() => buildLinkRequest({ amount: '10', desc: 'x', notes: '[1]' }), /JSON object/);
  assert.throws(() => buildLinkRequest({ amount: '10', desc: 'x', notes: '{bad' }), /valid JSON/);
  assert.throws(() => buildLinkRequest({ amount: '10', desc: 'x', currency: 'RUPEE' }), /3-letter/);
  assert.throws(() => buildLinkRequest({ amount: '10', desc: 'x', 'pass-fee': true, 'fee-rate': 'abc' }), /--fee-rate/);
});

test('rzp link fails cleanly without credentials and makes no request', async () => {
  const api = mockFetch([]);
  const { err, io } = capture();
  const code = await main(['link', '--amount', '10', '--desc', 'x'], { ...io, env: {}, fetch: api.fn });
  assert.equal(code, 1);
  assert.equal(api.calls.length, 0);
  assert.match(err[0], /RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET/);
});

test('rzp link reports API errors', async () => {
  const api = mockFetch([{ status: 400, body: { error: { description: 'reference_id already exists' } } }]);
  const { err, io } = capture();
  const code = await main(['link', '--amount', '10', '--desc', 'x', '--ref', 'dup'], { ...io, env: ENV, fetch: api.fn });
  assert.equal(code, 1);
  assert.match(err[0], /reference_id already exists/);
});

function payment(i, overrides = {}) {
  return {
    id: `pay_${i}`,
    amount: 10000,
    currency: 'INR',
    status: 'captured',
    method: 'upi',
    description: `item ${i}`,
    created_at: 1772323200 + i, // 2026-03-01
    notes: [],
    ...overrides,
  };
}

test('rzp income paginates, filters captured payments and totals them', async () => {
  const page1 = Array.from({ length: 100 }, (_, i) => payment(i, i % 10 === 0 ? { status: 'failed' } : {}));
  const page2 = [payment(100, { notes: { payment_link_id: 'plink_9' }, amount: 25050 })];
  const api = mockFetch([{ body: { items: page1 } }, { body: { items: page2 } }]);
  const { out, err, io } = capture();
  const now = () => new Date('2026-03-15T00:00:00Z');
  const code = await main(['income', '--since', '2026-03-01'], { ...io, env: ENV, fetch: api.fn, now });

  assert.equal(code, 0, err.join('\n'));
  assert.equal(api.calls.length, 2);
  const first = new URL(api.calls[0].url);
  assert.equal(first.pathname, '/v1/payments');
  assert.equal(first.searchParams.get('from'), '1772323200');
  assert.equal(first.searchParams.get('count'), '100');
  assert.equal(first.searchParams.get('skip'), '0');
  assert.equal(new URL(api.calls[1].url).searchParams.get('skip'), '100');

  // 90 captured on page 1 (every 10th failed) + 1 on page 2
  assert.equal(out.length, 92);
  assert.match(out[90], /^2026-03-01 {2}₹250\.50 {2}upi {2}item 100 {2}\(link\)$/);
  assert.equal(out[91], 'TOTAL ₹9250.50 from 91 captured payment(s) since 2026-03-01');
});

test('rzp income defaults to 7 days ago and supports --json', async () => {
  const api = mockFetch([{ body: { items: [payment(1), payment(2, { currency: 'USD', amount: 500 })] } }]);
  const { out, io } = capture();
  const now = () => new Date('2026-03-15T00:00:00Z');
  const code = await main(['income', '--json'], { ...io, env: ENV, fetch: api.fn, now });
  assert.equal(code, 0);
  assert.equal(new URL(api.calls[0].url).searchParams.get('from'), String(Date.UTC(2026, 2, 8) / 1000));
  const parsed = JSON.parse(out[0]);
  assert.equal(parsed.count, 2);
  assert.deepEqual(parsed.totals, { INR: 10000, USD: 500 });
});

test('rzp income rejects a bad --since before calling the API', async () => {
  const api = mockFetch([]);
  const { err, io } = capture();
  const code = await main(['income', '--since', '2026-02-30'], { ...io, env: ENV, fetch: api.fn });
  assert.equal(code, 1);
  assert.equal(api.calls.length, 0);
  assert.match(err[0], /invalid date/);
});

test('unknown commands and flags fail; help and version succeed', async () => {
  const { err, out, io } = capture();
  assert.equal(await main(['refund'], { ...io, env: ENV }), 1);
  assert.match(err[0], /unknown command/);
  assert.equal(await main(['link', '--bogus'], { ...io, env: ENV }), 1);
  assert.equal(await main(['--help'], { ...io, env: ENV }), 0);
  assert.match(out[0], /rzp link --amount/);
  assert.equal(await main(['--version'], { ...io, env: ENV }), 0);
});

test('credentials and key mode helpers', () => {
  assert.deepEqual(credentialsFromEnv({ RAZORPAY_KEY_ID: ' a ', RAZORPAY_KEY_SECRET: 'b' }), { keyId: 'a', keySecret: 'b' });
  assert.throws(() => credentialsFromEnv({ RAZORPAY_KEY_ID: 'a' }), /RAZORPAY_KEY_SECRET/);
  assert.equal(keyMode('rzp_test_x'), 'test');
  assert.equal(keyMode(['rzp', 'live', 'x'].join('_')), 'live');
  assert.equal(keyMode('something'), 'unknown');
});
