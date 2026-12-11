# razorpay-link-cli

A small command-line tool for [Razorpay](https://razorpay.com):

- `rzp link` creates a payment link. With `--pass-fee` it raises the amount so that you still receive the full amount after the gateway fee.
- `rzp income` lists the captured payments since a date and prints the total.

It has no runtime dependencies. It uses Node's built-in `fetch` and talks to the Razorpay REST API directly.

## Install

```sh
npm install -g razorpay-link-cli   # or, from a clone: npm install && npm link
rzp --help
```

You need Node.js 18.3 or newer.

## Credentials

The tool reads your keys **only** from these environment variables:

```sh
export RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
export RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxx
```

It never prints the secret. It has no default keys and reads no config file. Test keys (`rzp_test_…`) create test-mode links, and the output shows which mode you are in. Do not commit your keys. Keep them in your shell profile, a secret manager, or a `.env` file that you load yourself.

## `rzp link`

```sh
# Charge exactly 499
rzp link --amount 499 --desc "Consulting call"
# https://rzp.io/i/AbCdEf (payer pays ₹499, id plink_XXXX, test mode)

# Pass the gateway fee on to the payer, so you net 2999
rzp link --amount 2999 --desc "Workshop seat" --pass-fee
# https://rzp.io/i/GhIjKl (payer pays ₹3072, you net about ₹2999, id plink_XXXX, test mode)
# Description shown to the payer: "Workshop seat (incl. ₹73 payment processing fee)"

# Price already includes GST: say so in the description
rzp link --amount 1180 --desc "Annual plan" --gst-inclusive
# Description: "Annual plan (incl. GST)"

# Send the link to the customer by email and SMS, with your own reference and notes
rzp link --amount 750 --desc "Order A-102" \
  --name "Asha" --email asha@example.com --phone +919000000000 \
  --ref A-102 --notes '{"order":"A-102"}'

# Print the raw API response
rzp link --amount 100 --desc "Test" --json
```

| Option | Meaning |
| --- | --- |
| `--amount <n>` | Amount in major units (rupees for INR), up to 2 decimals. Required. |
| `--desc <text>` | Description shown on the payment page. Required. |
| `--currency <code>` | ISO currency code. Default `INR`. |
| `--pass-fee` | Gross up the amount so that you net `--amount` after fees. |
| `--fee-rate <r>` | Fee rate used by `--pass-fee`. Default `0.02` (2%). |
| `--fee-tax <r>` | Tax charged on the fee. Default `0.18` (18%). |
| `--gst-inclusive` | Append `(incl. GST)` to the description. |
| `--name`, `--email`, `--phone` | Customer details. Razorpay notifies by email or SMS when these are given. |
| `--ref <id>` | Your unique reference id. |
| `--notes <json>` | A JSON object stored on the link. |
| `--json` | Print the API response as JSON. |

### How `--pass-fee` works

Razorpay takes its fee, plus tax on that fee, out of the **gross** amount paid. To net `N`, the payer must be charged:

```
gross = ceil( N / (1 - feeRate × (1 + feeTaxRate)) )
```

The result is rounded up to a whole currency unit, so you never receive less than `N`. With the defaults (2% fee, 18% tax), `2999 → 3072`.

Fees vary by payment method and by account: international cards, corporate cards and some wallets cost more. Use `--fee-rate` to set your own rate. If you need exact fees for each payment method, Razorpay's *Customer Fee Bearer* setting adds the fee at checkout instead. In that case, leave out `--pass-fee`.

## `rzp income`

```sh
rzp income                       # last 7 days
rzp income --since 2026-01-01    # since midnight UTC on that date
rzp income --since 30d           # last 30 days
rzp income --since today
rzp income --since 2026-01-01T00:00:00+05:30
rzp income --since 30d --json    # machine-readable: payments, count, totals per currency
```

Sample output:

```
2026-01-03  ₹3072  upi  Workshop seat (incl. ₹73 payment processing fee)  (link)
2026-01-05  ₹499  card  Consulting call  (link)
TOTAL ₹3571 from 2 captured payment(s) since 2026-01-01
```

`rzp income` only reads data: it fetches every page of `/v1/payments` (100 per page) and keeps payments whose status is `captured`. Payments that came from a payment link are marked `(link)`. If you have payments in several currencies, you get one total per currency.

## Development

```sh
npm install
npm test          # node:test; the Razorpay API is mocked, no network access
npm run typecheck # tsc --checkJs over the JSDoc-typed sources and tests
npm run lint      # eslint
npm run build     # checks that the publishable files load (no compile step)
npm run check     # all of the above
```

The code is plain ES modules with JSDoc types:

- `src/fee.js`: amount parsing and the fee gross-up
- `src/dates.js`: parsing for `--since`
- `src/razorpay.js`: a minimal API client (`fetch` can be injected)
- `src/cli.js`: argument handling and output
- `bin/rzp.js`: the executable

## License

[MIT](LICENSE) © Sushant Ipte
