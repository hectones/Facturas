# SSO

## Invoice calculator

The invoice tab uses a Rust WebAssembly module for line rounding and invoice
totals. The compiled module is served from `public/invoice-calculator.wasm`.
Actor invoices group concepts by series; each concept includes a character,
description, quantity, and unit price.
After changing the Rust source, rebuild it with:

```sh
npm run build:wasm
```

This command requires the Rust stable toolchain and the
`wasm32-unknown-unknown` target.

Invoices are saved to the `Clients` or `Actors` collection in `Billing_DB`
before the browser's print dialog opens. Each invoice uses a UUID as MongoDB
`_id`, while `invoiceNumber` remains unique within its collection. Set
`MONGODB_URI` in `.env.local` to a rotated MongoDB connection string.
Every save re-checks the Google SSO session and the configured admin email.

Optional invoice payment details can be configured in `.env.local` with
`INVOICE_PAYMENT_DETAILS` as a quoted multiline value, one line per detail.
They appear in the client and actor print layouts and are omitted when the
setting is empty. Keep `.env.local` private and do not commit it.

