// Parsing for the `--since` option of `rzp income`.

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Parse a `--since` value into a Date.
 *
 * Accepted forms:
 *   - YYYY-MM-DD           midnight UTC on that day (calendar-validated)
 *   - full ISO 8601 string with a time, e.g. 2026-01-31T10:00:00+05:30
 *   - Nd                   N days before `now`, e.g. 7d, 30d
 *   - today / yesterday    midnight UTC of that day
 *
 * @param {string | undefined} value
 * @param {Date} [now]
 * @param {number} [defaultDays] used when value is empty/undefined
 * @returns {Date}
 */
export function parseSince(value, now = new Date(), defaultDays = 7) {
  if (value === undefined || value.trim() === '') {
    return new Date(now.getTime() - defaultDays * DAY_MS);
  }
  const text = value.trim();

  const relative = /^(\d+)d$/i.exec(text);
  if (relative) return new Date(now.getTime() - Number(relative[1]) * DAY_MS);

  const lower = text.toLowerCase();
  if (lower === 'today' || lower === 'yesterday') {
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return new Date(lower === 'today' ? midnight : midnight - DAY_MS);
  }

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly) {
    const [y, m, d] = [Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3])];
    const date = new Date(Date.UTC(y, m - 1, d));
    // Reject roll-overs such as 2026-02-30 -> 2026-03-02.
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
      throw new Error(`invalid date "${text}"`);
    }
    return date;
  }

  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) return date;
  }

  throw new Error(`invalid --since "${text}": use YYYY-MM-DD, an ISO timestamp, Nd (e.g. 7d), today or yesterday`);
}

/**
 * Seconds since the Unix epoch, as the Razorpay API expects.
 * @param {Date} date
 * @returns {number}
 */
export function toUnixSeconds(date) {
  return Math.floor(date.getTime() / 1000);
}
