# LedgerLens

LedgerLens is a self-hosted invoice, payment-tracking and bank-CSV reconciliation application. The authenticated UI and API run from one Node.js service; workspace data lives in PostgreSQL, not browser localStorage.

**Source repository:** https://github.com/fatimaaktar01760009289-commits/LedgerLens-Asset  
**Full-stack preview:** https://ledgerlens-fullstack-preview.onrender.com  
**Earlier static preview:** https://ledgerlens-asset.onrender.com

> **Preview warning:** The full-stack Render preview currently uses a Free web service and a Free PostgreSQL 17 database. The database expires on **29 January 2027** and the web service may sleep when idle. Use it only for short-term review with synthetic data. Do not enter real customer financial or personal information. It is not the buyer's production environment and carries no uptime, retention or backup guarantee. No paid Render resource is configured.

## Current product functionality

- Owner registration, secure sign-in/sign-out, PostgreSQL-backed sessions, workspace switching and verified password change. A password change revokes the account's other active sessions.
- Workspace-scoped customers, members, invoices, bank transactions, payments and audit records.
- OWNER / ADMIN / MEMBER roles. OWNER/ADMIN can issue single-use invite links for new or existing accounts; invite links are stored as token hashes, expire after seven days and can be revoked. An invite recipient can create a new account or prove an existing account password. Link delivery is manual; no email provider is configured. Only OWNER can grant ADMIN or remove members.
- Multi-line invoice creation/editing with quantity, unit price and server-validated totals; browser print / Save as PDF; draft, sent, partial, paid, overdue and void states. Invoices with payment history cannot be hard-deleted, and a paid invoice must have its active payments reversed before it can be voided.
- Partial manual payments and partial bank-linked reconciliation. Payment reversal requires a reason and retains the original payment, date, amount, linked transaction, reversal timestamp, actor and reason; reversed allocations are excluded from applied balances.
- Bank transaction creation/editing, statement CSV import, duplicate fingerprint detection, ignore/restore and safe-delete controls. Transactions with payment history are locked. Imported arbitrary CSV columns are not retained; a migration also redacts such legacy payloads while preserving canonical transaction fields.
- Human-confirmed reconciliation suggestions. Suggestions are not authoritative; users must verify the underlying statement and invoice.
- Currency-separated dashboard/report totals and receivables ageing buckets. Mixed currencies are never added together.
- Invoice CSV import/export with itemized line-item round-trip and VOID status. CSV rows that contain a paid amount/status without the underlying payment-allocation history are rejected rather than silently losing financial records. Transaction CSV export is available.
- Workspace JSON backup/restore with validation and retained payment-reversal history. Separate GPG-encrypted PostgreSQL backup/restore scripts support whole-database disaster recovery.
- Role-gated audit, workspace settings and backup operations; same-origin protection for state-changing requests; Helmet security headers, CSP, Zod input validation, rate limits and PostgreSQL-backed session storage.
- A real custom WebGL 3D scene (rotating torus/particle geometry, depth-tested pixels, CSS perspective/orbit layers and pointer-responsive depth). Reduced-motion preferences are respected. No fake customer names, invoices, revenue, usage counts or financial results are displayed.

LedgerLens does not connect directly to bank accounts, fetch statements automatically, move funds, process card payments, email invoices, calculate jurisdiction-specific taxes or replace a statutory general ledger. Users remain responsible for the correctness of source records and reconciliation choices.

## Run locally with Docker Compose

Requirements: Docker Engine and Docker Compose v2.

1. Copy `.env.example` to `.env`.
2. Set a unique, long random `POSTGRES_PASSWORD` and a `SESSION_SECRET` of at least 32 random bytes. Keep `.env` outside source control.
3. For local HTTP use `APP_ORIGIN=http://localhost:3000`, `NODE_ENV=development`, `COOKIE_SECURE=false`.
4. Start the stack:

```bash
docker compose up --build -d
docker compose ps
```

5. Open http://localhost:3000, register the first OWNER account, and verify http://localhost:3000/healthz reports a healthy database.

PostgreSQL data is stored in the named Docker volume `ledgerlens_db`. The application runs checksummed, PostgreSQL advisory-lock-protected SQL migrations before starting the API.

## Buyer-owned HTTPS deployment

Use a buyer-controlled server with Docker, a domain pointing to the server, inbound TCP 80/443 and persistent storage. Set the following values in `.env`:

```dotenv
NODE_ENV=production
POSTGRES_PASSWORD=<long-random-URL-safe-secret>
SESSION_SECRET=<at-least-32-random-bytes>
DOMAIN=ledgerlens.example.com
APP_ORIGIN=https://ledgerlens.example.com
COOKIE_SECURE=true
APP_PORT=3000
```

Then run:

```bash
docker compose --profile https up --build -d
docker compose ps
```

Caddy provisions and renews TLS for the configured domain and proxies to the app. Keep PostgreSQL private. Do not use example secrets, weak passwords or `COOKIE_SECURE=false` in production. Restrict server access, monitor database/storage capacity, patch the host and containers, and configure off-host encrypted backups. Review hosting costs, persistence, recovery objectives and regional privacy requirements before choosing infrastructure.

## Backup and restore

### Workspace-level JSON backup

The OWNER/ADMIN interface/API can export and restore a single workspace's customers, invoices, line items, bank transactions, payments and reversal metadata. Restore replaces records only in the selected workspace; it does not replace user accounts, session rows or historical audit records.

### Full PostgreSQL disaster recovery

Install GnuPG on the host, create a strong passphrase file outside the repository and restrict its permissions (for example, `chmod 600`). Set the following before running the encrypted backup script:

```bash
export BACKUP_PASSPHRASE_FILE=/secure/path/ledgerlens-backup-passphrase.txt
export BACKUP_DIR=/secure/backups
bash scripts/backup.sh
```

Restore is destructive. First make a current backup, then explicitly confirm:

```bash
export BACKUP_PASSPHRASE_FILE=/secure/path/ledgerlens-backup-passphrase.txt
RESTORE_CONFIRM=YES bash scripts/restore.sh /secure/backups/ledgerlens-postgres-YYYYMMDDTHHMMSSZ.dump.gpg
```

Rehearse restore into a separate staging database before trusting a backup for disaster recovery. Store the backup and passphrase separately. Define retention, rotation, monitoring and recovery procedures for the buyer's own environment.

## Development and verification

```bash
npm install
npx prisma generate
npm run typecheck
npm run build
node dist/migrate.js
npm test
```

GitHub Actions currently covers:
- Production dependency audit report and production-only CycloneDX SBOM artifact.
- Prisma client generation, strict TypeScript check and production build.
- Fresh PostgreSQL migrations, migration rerun and a populated legacy-database upgrade test (including raw bank-row redaction).
- Pruned production Docker image boot, health endpoint, UI/WebGL assets, anonymous API denial and cross-origin write rejection.
- PostgreSQL-backed HTTP integration tests for workspace isolation, invitation/session lifecycle, password change/session revocation, invoices, partial payments, non-destructive reversal, transaction lifecycle, CSV import/export, currency reports, backup/restore and authorization.
- Real Chromium browser end-to-end coverage for WebGL pixels, registration, itemized invoice creation, partial payment, manual transaction creation, human-confirmed reconciliation, currency reports and session persistence.
- Separate live-preview Chromium/WebGL verification with a screenshot artifact.

A green automated pipeline is engineering evidence, not an independent penetration test, accounting/tax certification, accessibility audit, load/performance certification or acceptance of buyer production operations. Before handling real financial data, deploy to buyer-controlled staging and perform an independent review and encrypted backup/restore drill.

## Core API routes

| Area | Important routes |
|---|---|
| Authentication | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/change-password`, `GET /api/me` |
| Customers | `GET/POST /api/customers`, `PATCH/DELETE /api/customers/:id` |
| Invoices | `GET/POST /api/invoices`, `PATCH/DELETE /api/invoices/:id`, `POST /api/invoices/:id/payments` |
| Payments | `POST /api/payments/:paymentId/reverse` |
| Transactions | `GET/POST /api/transactions`, `PATCH/DELETE /api/transactions/:id`, `POST /api/transactions/:id/ignore`, `POST /api/transactions/:id/unignore` |
| Imports / reconciliation | `POST /api/import/invoices`, `POST /api/import/transactions`, `POST /api/reconcile/:transactionId/:invoiceId` |
| Workspace collaboration | `GET/POST /api/org/invites`, `GET /api/invites/:token`, `POST /api/invites/accept`, `DELETE /api/org/invites/:id` |
| Reports / data | `GET /api/reports/summary`, `GET /api/export/invoices.csv`, `GET /api/export/transactions.csv`, `GET /api/backup`, `POST /api/backup/restore`, `GET /api/audit` |
| Health | `GET /healthz` |

All authenticated business data is scoped to the active organization. Unsafe browser requests require the expected same-origin Origin header; API responses use no-store caching. Sessions are held in PostgreSQL with HTTP-only, SameSite cookies and Secure cookies in production.

## Known limitations and commercial diligence

LedgerLens is a focused invoice/payment reconciliation product, not a complete accounting or compliance platform. It does not currently provide:
- MFA, email verification, self-service password reset or recovery.
- Automated invitation email delivery (invite links must be sent manually).
- Workspace ownership transfer.
- Server-side PDF generation (browser print / Save as PDF is provided).
- Recurring invoices, tax calculation, statutory accounting rules or full general-ledger functionality.
- Direct bank feeds, automatic statement retrieval, money movement or payment processing.
- Tamper-proof external audit storage or distributed abuse-rate limiting.
- Independent penetration testing, third-party security certification or legal/accounting compliance approval.

Before sale or commercial production use, the buyer should verify the exact commit and source archive, seller IP title/provenance, third-party and open-source licenses, accessibility/performance/concurrency, privacy/retention obligations, security findings, and backup recovery. No customers, revenue, profit, traction, certifications, regulatory approvals or independent security results are claimed.

## Outright asset-sale intent

The intended transaction is a **one-time outright assignment of seller-owned transferable software assets**, not a subscription, recurring SaaS revenue arrangement or per-copy licence. A repository transfer is not itself a legal transfer of IP. The unsigned template in `docs/ASSET_TRANSFER_AGREEMENT_TEMPLATE.md` and `docs/BUYER_ACCEPTANCE_CHECKLIST.md` are starting points only; qualified counsel must review the precise asset schedule, contribution/contractor rights, third-party license obligations, governing law, liabilities and signed transfer. Seller's personal GitHub/Render/vendor accounts and third-party services are excluded unless separately and lawfully assigned.
