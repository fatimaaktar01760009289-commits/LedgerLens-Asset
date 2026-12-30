# LedgerLens

Local-first invoice tracking and bank-CSV payment reconciliation for freelancers and small businesses.

**Live preview:** https://ledgerlens-asset.onrender.com  
**Source:** https://github.com/fatimaaktar01760009289-commits/LedgerLens-Asset

## Current product scope

- Create, edit, and delete invoices.
- Import invoice records from CSV.
- Import bank transactions from CSV.
- Review suggested invoice/payment matches and confirm them manually.
- Track paid, partially paid, unpaid, and overdue balances.
- Export invoice and transaction CSV files.
- Export and restore a JSON backup.
- Store business name and currency preferences locally in the browser.

## Important limitations

This is a single-browser, local-first application. It currently has no user accounts, server-side database, cloud synchronization, multi-user collaboration, live bank connection, payment processing, automated accounting/tax calculation, or guaranteed matching accuracy. Data is stored in the browser's local storage and can be lost if browser storage is cleared. Export backups regularly.

A public static preview is provided for evaluation. Do not use it as the sole record system for critical financial data. Use copies or synthetic data for evaluation and verify every imported record and suggested match against the original source.

## Run locally

Open `index.html` in a modern browser, or serve this directory with any static HTTP server. No build step or package installation is required.

## CSV import columns

Invoice CSV requires an invoice number, customer, and total amount. Optional columns include issue date, due date, and notes. Accepted header variations are implemented in the importer.

Bank CSV requires amount. Optional columns include date, description, and reference. Positive amounts are treated as incoming funds; negative amounts are not suggested as invoice payments.

## Privacy and security

The app is designed to process records in the browser and does not intentionally transmit invoice or transaction records to a LedgerLens backend. This has not yet been independently verified by a third-party security audit. See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

## Development checks

Run:

```bash
node tests/smoke.cjs
```

The smoke tests check static JavaScript syntax and a set of core source-level invariants. They are not a substitute for browser end-to-end, accessibility, penetration, or accounting validation.

## Asset-sale status

This repository is a software asset under development, not an established operating business. No customer count, revenue, profitability, or market traction is claimed. The product name has not been trademark-cleared. Third-party ownership and license provenance must be reviewed before any exclusive IP assignment. See [SELLER-READINESS.md](SELLER-READINESS.md).

## License / evaluation

All rights reserved unless a separate written agreement signed by the rights holder states otherwise. A buyer must independently verify ownership, third-party license obligations, and the exact assets included in any proposed transaction. This repository does not itself transfer intellectual-property ownership.


## Full-stack self-hosted backend (active development)

The repository now includes a Node.js/Express API, PostgreSQL/Prisma data model, session authentication, organization-scoped records, invoice/payment/reconciliation endpoints, CSV transaction import, reports, CSV export, audit events, and Docker Compose configuration.

### Local backend setup

1. Copy `.env.example` to `.env` and set a strong `SESSION_SECRET`.
2. Set `POSTGRES_PASSWORD` and `APP_ORIGIN` in the same `.env` file.
3. Run `docker compose up --build`.
4. The API health endpoint is `/healthz`; API routes are under `/api`.

For local development outside Docker, install Node.js 22+, PostgreSQL 17+, run `npm install`, `npx prisma generate`, `npx prisma db push`, then `npm run dev`.

**Status disclosure:** This backend is under active development. The existing static browser interface has not yet been integrated with these APIs. Do not use this build with real financial records until automated integration tests, backup restore, authorization review, deployment verification, and an independent security review have been completed. The Docker bootstrap currently synchronizes the Prisma schema on startup; a reviewed, versioned migration workflow is required before production release.
