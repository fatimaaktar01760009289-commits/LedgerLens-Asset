# LedgerLens — Engineering Release Notes

## Release snapshot — 30 December 2026

Repository branch: `main`  
Full-stack preview: https://ledgerlens-fullstack-preview.onrender.com  
Intended delivery model: one-time outright assignment of seller-owned transferable software assets.

### Functional scope in this snapshot

- PostgreSQL-backed workspaces, customer records, itemized invoices and bank transactions.
- Workspace-scoped authorization, owner/admin/member roles, secure invitation links and verified password changes.
- Multi-line invoice editing, browser print / Save as PDF, partial payments and non-destructive reason-required payment reversals.
- Bank CSV import, duplicate detection, human-confirmed reconciliation, transaction edit/ignore/delete safeguards.
- Currency-separated summaries and receivables ageing.
- Invoice/transaction CSV export, formula neutralization, itemized CSV round-trip protections, workspace JSON backup/restore and encrypted full-Postgres backup scripts.
- Custom WebGL 3D scene with depth-tested geometry/particles, rotation, pointer-responsive perspective layers and reduced-motion support.
- Buyer deployment, security, threat-model, acceptance and outright asset-transfer documentation.

### Automated verification evidence

The GitHub Actions production workflow includes:
- Production dependency advisory report and CycloneDX SBOM artifact.
- Prisma Client generation, strict TypeScript check and build.
- Clean PostgreSQL migration plus migration rerun.
- Upgrade test from the original populated schema, including legacy bank-CSV raw-data redaction.
- Pruned production Docker image boot against PostgreSQL, HTTP health, app assets, anonymous API denial and same-origin write guard.
- PostgreSQL HTTP integration tests for tenant isolation, invitations/session isolation, customers, itemized invoices, transaction lifecycle, payment/reversal, concurrent allocation, CSV import/export, reports and backup/restore.
- Live Chromium test of the deployed WebGL canvas, actual rendered pixels, login/registration UI, and browser error count (push-triggered). Commit `1e95d52a7e1461c16e5d40ddde3ceaacc4969198` rendered 8,913 non-transparent pixels at 691×470 with zero uncaught browser errors and an uploaded screenshot artifact. Production CI now additionally runs authenticated app E2E through invoice creation, partial payment, manual bank transaction creation and confirmed reconciliation; its latest run is still in progress.

These automated checks are engineering evidence, not a third-party penetration test, financial/accounting certification, statutory tax approval, accessibility audit, load test, uptime guarantee or production customer-data acceptance.

### Known launch blockers / limitations

- MFA, self-service password reset, email verification and automatic invitation email delivery are not implemented.
- Browser print-to-PDF is available; no server-side PDF rendering engine exists.
- No direct bank feeds, funds movement, payment processor, statutory tax engine or full general ledger.
- The in-database audit trail is not tamper-proof against a database administrator.
- No independent security audit or production backup/restore drill with buyer-controlled infrastructure has been completed.
- The temporary Render Free Postgres preview expires 29 January 2027 and must not hold real customer financial records.

Do not market the application as independently audited, certified, legally/accounting compliant, or fully approved for regulated production use without separate evidence and approvals.
