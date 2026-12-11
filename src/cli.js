import { parseArgs } from 'node:util';
import { DEFAULT_FEE_RATE, DEFAULT_FEE_TAX_RATE, formatMinor, grossUp, toMinorUnits } from './fee.js';
import { parseSince, toUnixSeconds } from './dates.js';
import { createClient, credentialsFromEnv, keyMode } from './razorpay.js';

export const VERSION = '0.1.0';

const HELP = `rzp - Razorpay payment links and income from the command line

Usage:
  rzp link --amount <n> --desc <text> [options]
  rzp income [--since <date>] [--json]
  rzp --help | --version

rzp link options:
  --amount <n>        amount to collect, e.g. 499 or 499.50 (required)
  --desc <text>       description shown to the payer (required)
  --currency <code>   currency code (default INR)
  --pass-fee          gross up the amount so you net --amount after gateway fees
  --fee-rate <r>      gateway fee rate used by --pass-fee (default ${DEFAULT_FEE_RATE})
  --fee-tax <r>       tax rate on the gateway fee (default ${DEFAULT_FEE_TAX_RATE})
  --gst-inclusive     add "(incl. GST)" to the description
  --name <text>       customer name
  --email <addr>      customer email (Razorpay emails the link)
  --phone <number>    customer phone (Razorpay sends an SMS)
  --ref <id>          your reference id (must be unique per link)
  --notes <json>      JSON object of notes, e.g. '{"order":"A1"}'
  --json              print the API response as JSON

rzp income options:
  --since <date>      YYYY-MM-DD, ISO timestamp, Nd (e.g. 30d), today, yesterday
                      (default: 7 days ago)
  --json              print captured payments and totals as JSON

Credentials are read from RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.
`;

/**
 * @typedef {object} Io
 * @property {Record<string, string | undefined>} env
 * @property {typeof fetch} [fetch]
 * @property {(line: string) => void} out
 * @property {(line: string) => void} err
 * @property {() => Date} [now]
 */

/**
 * @param {number} minor
 * @param {string} currency
 */
export function formatMoney(minor, currency) {
  return currency === 'INR' ? `₹${formatMinor(minor)}` : `${currency} ${formatMinor(minor)}`;
}

/**
 * @param {string | undefined} value
 * @param {string} flag
 */
function parseRate(value, flag) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n) || n < 0) throw new Error(`${flag} must be a non-negative number`);
  return n;
}

/**
 * Build the Razorpay payload for `rzp link` without calling the API.
 * @param {Record<string, string | boolean | undefined>} opts
 */
export function buildLinkRequest(opts) {
  const amountText = typeof opts.amount === 'string' ? opts.amount : undefined;
  const desc = typeof opts.desc === 'string' ? opts.desc.trim() : '';
  if (!amountText) throw new Error('--amount is required');
  if (!desc) throw new Error('--desc is required');

  const currency = (typeof opts.currency === 'string' ? opts.currency : 'INR').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('--currency must be a 3-letter code');

  const net = toMinorUnits(amountText);
  if (net < 100) throw new Error('--amount must be at least 1');

  let charge = net;
  let fee = 0;
  if (opts['pass-fee']) {
    ({ gross: charge, fee } = grossUp(net, {
      feeRate: parseRate(/** @type {string | undefined} */ (opts['fee-rate']), '--fee-rate'),
      feeTaxRate: parseRate(/** @type {string | undefined} */ (opts['fee-tax']), '--fee-tax'),
    }));
  }

  let description = desc;
  if (opts['gst-inclusive']) description += ' (incl. GST)';
  if (fee > 0) description += ` (incl. ${formatMoney(fee, currency)} payment processing fee)`;

  /** @type {Record<string, unknown> | undefined} */
  let notes;
  if (typeof opts.notes === 'string') {
    try {
      notes = JSON.parse(opts.notes);
    } catch {
      throw new Error('--notes must be valid JSON');
    }
    if (!notes || typeof notes !== 'object' || Array.isArray(notes)) throw new Error('--notes must be a JSON object');
  }

  const name = typeof opts.name === 'string' ? opts.name : undefined;
  const email = typeof opts.email === 'string' ? opts.email : undefined;
  const contact = typeof opts.phone === 'string' ? opts.phone : undefined;

  /** @type {Record<string, unknown>} */
  const payload = {
    amount: charge,
    currency,
    description,
    notify: { sms: Boolean(contact), email: Boolean(email) },
  };
  if (typeof opts.ref === 'string') payload.reference_id = opts.ref;
  if (name || email || contact) payload.customer = { name, email, contact };
  if (notes) payload.notes = notes;

  return { payload, net, charge, fee, currency };
}

/**
 * @param {string[]} args
 * @param {Io} io
 */
async function runLink(args, io) {
  const { values } = parseArgs({
    args,
    options: {
      amount: { type: 'string' },
      desc: { type: 'string' },
      currency: { type: 'string' },
      'pass-fee': { type: 'boolean' },
      'fee-rate': { type: 'string' },
      'fee-tax': { type: 'string' },
      'gst-inclusive': { type: 'boolean' },
      name: { type: 'string' },
      email: { type: 'string' },
      phone: { type: 'string' },
      ref: { type: 'string' },
      notes: { type: 'string' },
      json: { type: 'boolean' },
    },
    strict: true,
  });
  const request = buildLinkRequest(values);
  const creds = credentialsFromEnv(io.env);
  const client = createClient(creds, { fetch: io.fetch });
  const link = await client.createPaymentLink(request.payload);

  if (values.json) {
    io.out(JSON.stringify(link, null, 2));
    return 0;
  }
  const mode = keyMode(creds.keyId);
  const parts = [`payer pays ${formatMoney(request.charge, request.currency)}`];
  if (request.fee > 0) parts.push(`you net about ${formatMoney(request.net, request.currency)}`);
  parts.push(`id ${link.id}`, `${mode} mode`);
  io.out(`${link.short_url} (${parts.join(', ')})`);
  return 0;
}

/**
 * @param {string[]} args
 * @param {Io} io
 */
async function runIncome(args, io) {
  const { values } = parseArgs({
    args,
    options: { since: { type: 'string' }, json: { type: 'boolean' } },
    strict: true,
  });
  const now = io.now ? io.now() : new Date();
  const since = parseSince(values.since, now);
  const creds = credentialsFromEnv(io.env);
  const client = createClient(creds, { fetch: io.fetch });
  const payments = await client.listPayments({ from: toUnixSeconds(since) });
  const captured = payments.filter((p) => p.status === 'captured');

  /** @type {Record<string, number>} */
  const totals = {};
  for (const p of captured) totals[p.currency] = (totals[p.currency] ?? 0) + p.amount;

  if (values.json) {
    io.out(JSON.stringify({ since: since.toISOString(), count: captured.length, totals, payments: captured }, null, 2));
    return 0;
  }

  for (const p of captured) {
    const day = new Date(p.created_at * 1000).toISOString().slice(0, 10);
    const fromLink = !Array.isArray(p.notes) && p.notes?.payment_link_id ? '(link)' : '';
    io.out([day, formatMoney(p.amount, p.currency), p.method ?? '', p.description ?? '', fromLink].filter(Boolean).join('  '));
  }
  const totalText = Object.keys(totals).length
    ? Object.entries(totals).map(([cur, amt]) => formatMoney(amt, cur)).join(' + ')
    : formatMoney(0, 'INR');
  io.out(`TOTAL ${totalText} from ${captured.length} captured payment(s) since ${since.toISOString().slice(0, 10)}`);
  return 0;
}

/**
 * Run the CLI. Returns the process exit code instead of exiting, so it is testable.
 * @param {string[]} argv arguments after the program name
 * @param {Io} io
 * @returns {Promise<number>}
 */
export async function main(argv, io) {
  const [command, ...rest] = argv;
  try {
    if (!command || command === '--help' || command === '-h' || command === 'help') {
      io.out(HELP);
      return command ? 0 : 1;
    }
    if (command === '--version' || command === '-v') {
      io.out(VERSION);
      return 0;
    }
    if (command === 'link') return await runLink(rest, io);
    if (command === 'income') return await runIncome(rest, io);
    io.err(`unknown command "${command}". Run rzp --help.`);
    return 1;
  } catch (error) {
    io.err(`error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}
