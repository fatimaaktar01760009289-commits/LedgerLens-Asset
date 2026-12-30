# LedgerLens

LedgerLens is a self-hosted invoice register and bank-CSV payment reconciliation application for freelancers and small businesses. The product UI is served by the same Node.js application as its API; financial records are stored in PostgreSQL, not browser local storage.

**Source:** https://github.com/fatimaaktar01760009289-commits/LedgerLens-Asset  
**Full-stack live preview:** https://ledgerlens-fullstack-preview.onrender.com  
**Earlier static preview:** https://ledgerlens-asset.onrender.com

> Preview status: the Docker-based full-stack preview is live on Render Free in Singapore with private PostgreSQL 17. The database expires on **29 January 2027** and the free web service may sleep when idle. This disposable preview is for short-term review only; do not store real customer financial data here or treat it as production hosting. The earlier static preview remains a separate service. The disposable full-stack preview auto-deploys main-branch commits; GitHub source/production checks run independently, and this preview policy is not a substitute for buyer-controlled production release approval. No paid resource was created.

## Application capabilities

- Owner registration, sign-in, sign-out, PostgreSQL-backed sessions and organization/workspace switching.
- Organization-scoped customers, invoices, bank transactions and payments; add/edit/delete customers and add existing registered users as workspace members (owner-controlled administration, no invite email).
- Create, edit, issue and void itemized invoices with multiple description/quantity/unit-price lines and a calculated total; print or save a customer-facing invoice as PDF from the browser. An invoice with payment history cannot be hard-deleted.
- Partial manual payments and bank-transaction-linked partial reconciliation, with reason-required, audited reversal controls for correcting allocations.
- CSV import for invoices and bank transactions, with duplicate transaction fingerprints and row-level rejection reporting.
- Suggested invoice/transaction matches that require human confirmation.
- Paid, partial, unpaid, overdue and void states; outstanding/received/invoiced summaries.
- Invoice CSV export/import round-trips itemized line details and VOID status; CSV rows with payment history are rejected with a clear reason instead of silently dropping allocations. Transaction CSV export, organization-scoped JSON backup and validated restore preserve reversal metadata.
- Role-gated workspace settings, JSON backup/restore and audit trail (OWNER/ADMIN); only OWNER can grant ADMIN or remove a member.
- A GPU-rendered WebGL torus with pointer-responsive CSS 3D depth, orbital motion, and reduced-motion support. Scene values remain placeholders until an authenticated workspace has loaded; no sample revenue or customers are shown.

LedgerLens does not connect directly to bank accounts, initiate transfers, process card payments, send invoices by email, calculate taxes, or guarantee matching accuracy. Users must verify imported statements and every suggested match.

## Optional Render preview deployment

The checked-in render.yaml describes a separate Docker web service and private PostgreSQL connection on Render Free plans in Singapore. The current repository's existing static site is not converted or destroyed. The free Postgres preview expires 30 days after creation (29 January 2027 for the currently provisioned preview database), and the free web service can sleep when idle. It is for short-term workflow review only, not for real customer financial data, durable backups, uptime commitments or production launch. No paid plan is selected by this Blueprint. A first Blueprint sync must be reviewed and approved in Render before the service is created. For ongoing commercial operation, deploy on buyer-controlled infrastructure or select appropriately sized paid infrastructure after reviewing current costs and retention requirements.

## Release notes

- [Engineering release notes: current feature scope, CI evidence and known limits](docs/RELEASE_NOTES.md)

## Run locally with Docker

Requirements: Docker Engine and Docker Compose v2.

1. Copy .env.example to .env.
2. Set POSTGRES_PASSWORD to a long random URL-safe value (hex is suitable), and SESSION_SECRET to at least 32 random bytes.
3. Keep APP_ORIGIN=http://localhost:3000, NODE_ENV=development, and COOKIE_SECURE=false for local HTTP.
4. Run:

```bash
docker compose up --build -d
docker compose ps
```

5. Open http://localhost:3000 and register the first owner account. Confirm the API/database health at http://localhost:3000/healthz.

The container runs checksummed, advisory-lock-protected SQL migrations before starting the API. PostgreSQL data is stored in the named Docker volume ledgerlens_db.

## Production HTTPS deployment

Use a buyer-owned server with Docker, a DNS name pointing to it, inbound TCP ports 80/443, and persistent storage. Edit .env:

```dotenv
NODE_ENV=production
POSTGRES_PASSWORD=<long-random-URL-safe-secret>
SESSION_SECRET=<at-least-32-random-bytes>
DOMAIN=ledgerlens.example.com
APP_ORIGIN=https://ledgerlens.example.com
COOKIE_SECURE=true
APP_PORT=3000
```

Then start the stack with the Caddy HTTPS profile:

```bash
docker compose --profile https up --build -d
docker compose ps
```

Caddy obtains and renews TLS certificates for the configured domain and proxies traffic to the app. Do not expose PostgreSQL publicly. Do not run production with COOKIE_SECURE=false, weak secrets, or the default example values. Use a host firewall, restrict SSH, update the OS/Docker regularly, monitor disk/database capacity, and maintain off-host encrypted backups.

## Encrypted PostgreSQL backup and restore

Install GnuPG on the host. Create a strong passphrase file outside the repository and restrict it to the deployment operator (for example, mode 0600). The scripts use OpenPGP AES-256 authenticated encryption so corruption or tampering is detected at decryption. Set BACKUP_PASSPHRASE_FILE and optionally BACKUP_DIR in the shell before running:

```bash
export BACKUP_PASSPHRASE_FILE=/secure/path/ledgerlens-backup-passphrase.txt
export BACKUP_DIR=/secure/backups
bash scripts/backup.sh
```

Restore is destructive and requires an explicit environment confirmation after taking a current backup:

```bash
export BACKUP_PASSPHRASE_FILE=/secure/path/ledgerlens-backup-passphrase.txt
RESTORE_CONFIRM=YES bash scripts/restore.sh /secure/backups/ledgerlens-postgres-YYYYMMDDTHHMMSSZ.dump.gpg
```

Test restore into a separate staging database before relying on a backup for disaster recovery. Keep passphrases separate from backup files. The in-app JSON restore replaces records only in the selected workspace and does not replace PostgreSQL users, session rows or audit history; full disaster recovery uses the encrypted PostgreSQL backup.

## Development and test commands

```bash
npm install
npx --yes prisma@6.19.3 generate
npm run typecheck
npm run build
node dist/migrate.js
npm test
```

The GitHub Actions workflow runs TypeScript checks, build, fresh/repeated migrations, a populated legacy-database upgrade test (including raw CSV data redaction), a pruned Docker runtime boot, and PostgreSQL-backed HTTP integration tests. It also publishes a production-only CycloneDX SBOM and dependency-audit evidence as a 30-day CI artifact. A passing pipeline is necessary but not a substitute for production staging, browser-device testing, security review, load testing, accounting validation or a recovery drill.

## Data model and API

Core entities: User, Organization, Membership, Customer, Invoice, BankTransaction, Payment and AuditLog.

Important routes:
- POST /api/auth/register, POST /api/auth/login, POST /api/auth/logout, GET /api/me
- GET/POST /api/customers
- GET/POST/PATCH/DELETE /api/invoices
- POST /api/invoices/:id/payments
- GET/POST /api/transactions, POST /api/import/transactions
- POST /api/reconcile/:transactionId/:invoiceId
- GET /api/reports/summary, GET /api/export/invoices.csv
- GET /api/backup, POST /api/backup/restore, GET /api/audit
- GET /healthz

All authenticated business data reads and writes are scoped to the active organization. State-changing browser requests require the same-origin Origin header; Helmet serves a same-origin external JavaScript asset under CSP. Sessions use PostgreSQL and HTTP-only SameSite cookies. The first registration creates the first workspace OWNER. OWNER/ADMIN can add existing registered LedgerLens users; only OWNER can grant ADMIN or remove members. No invitation email is sent.

## Current release limitations and buyer diligence

This repository is not yet independently security-audited or certified. It does not currently implement MFA, self-service password reset, email verification, invitations, an immutable append-only audit store, server-side PDF generation, scheduled recurring invoices, tax rules, direct bank feeds, payment processing, or accounting-standard general-ledger reporting. The app is a focused invoice/payment reconciliation tool, not a substitute for a regulated accounting system.

Before a commercial production rollout, complete:
- A real staging deployment with persistent PostgreSQL, HTTPS, backups and a successful restore drill.
- Browser/device, accessibility, performance, concurrency and accounting edge-case testing.
- Independent penetration/security review, threat model and incident-response procedure.
- Privacy/retention review, data-processing terms and operational monitoring.
- Code, dependency, design and media provenance/license review, plus trademark and seller-title checks.

No customers, revenue, profit, traction, certifications or independent security approval are claimed. See SELLER-READINESS.md.

## Asset-sale and rights

The intended transaction is a one-time outright assignment of seller-owned transferable intellectual-property rights, not a recurring subscription. A buyer must verify ownership and the exact assets included. Third-party dependencies remain subject to their own licenses; seller GitHub, Render, email and other personal accounts are excluded and the buyer should deploy using buyer-owned accounts. A repository or this README does not itself transfer title. Any sale requires a signed written agreement and appropriate legal review.
