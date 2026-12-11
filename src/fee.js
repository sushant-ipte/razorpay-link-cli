// Fee gross-up maths. All money values are integers in the smallest currency
// unit (paise for INR) so no floating-point rounding leaks into amounts.

/** Default gateway fee rate (2%). Check your own Razorpay pricing. */
export const DEFAULT_FEE_RATE = 0.02;
/** Default tax charged on the gateway fee (18%). */
export const DEFAULT_FEE_TAX_RATE = 0.18;

/**
 * Convert a decimal amount string/number in major units (e.g. rupees) to
 * integer minor units (e.g. paise). Accepts at most two decimal places.
 * @param {string | number} value
 * @returns {number}
 */
export function toMinorUnits(value) {
  const text = String(value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error(`invalid amount "${text}": use a positive number with up to 2 decimals`);
  }
  const [whole = '0', frac = ''] = text.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/**
 * Format integer minor units as a major-unit string, dropping ".00".
 * @param {number} minor
 * @returns {string}
 */
export function formatMinor(minor) {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return frac === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Gross up a net amount so that, after the gateway deducts its fee plus tax
 * on that fee (both charged on the gross), the merchant still receives `net`.
 *
 *   gross * (1 - feeRate * (1 + feeTaxRate)) >= net
 *
 * The result is rounded UP to a multiple of `roundTo` (default 100 = a whole
 * rupee) so the merchant never nets less than asked.
 *
 * @param {number} net Amount the merchant wants to receive, in minor units.
 * @param {{ feeRate?: number, feeTaxRate?: number, roundTo?: number }} [options]
 * @returns {{ gross: number, fee: number }} gross to charge and the fee portion (gross - net)
 */
export function grossUp(net, options = {}) {
  const { feeRate = DEFAULT_FEE_RATE, feeTaxRate = DEFAULT_FEE_TAX_RATE, roundTo = 100 } = options;
  if (!Number.isInteger(net) || net <= 0) throw new Error('net amount must be a positive integer in minor units');
  if (!(feeRate >= 0 && feeRate < 1)) throw new Error('fee rate must be between 0 and 1');
  if (!(feeTaxRate >= 0)) throw new Error('fee tax rate must be 0 or more');
  if (!Number.isInteger(roundTo) || roundTo < 1) throw new Error('roundTo must be a positive integer');

  const effective = feeRate * (1 + feeTaxRate);
  if (effective >= 1) throw new Error('fee plus tax must be below 100%');
  if (effective === 0) return { gross: net, fee: 0 };

  // Work in integer steps of 1e-8 so float drift cannot push a value that
  // divides exactly a hair above a whole number before rounding up.
  const SCALE = 100_000_000;
  const keep = SCALE - Math.round(effective * SCALE);
  const exact = Math.ceil((net * SCALE) / keep);
  const gross = Math.ceil(exact / roundTo) * roundTo;
  return { gross, fee: gross - net };
}
