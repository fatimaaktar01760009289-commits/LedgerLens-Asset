# LedgerLens — Seller Readiness

**Status: PRE-RELEASE SOFTWARE ASSET — NOT CLEARED FOR REAL CUSTOMER PRODUCTION.**  
Review date: 30 December 2026

This status is deliberately conservative. Automated checks cover a meaningful portion of the application, but they do not replace buyer-controlled deployment, independent security/accounting review or legal proof of IP ownership.

## Current implementation

The repository contains:
- PostgreSQL 17 schema and ordered, checksummed SQL migrations with an advisory-lock migration runner.
- Express API, PostgreSQL-backed sessions, bcrypt password hashing, workspace isolation and OWNER/ADMIN/MEMBER authorization.
- Owner registration, sign-in/out, workspace switching, verified password change and revocation of prior sessions.
- New/existing-account invitation flow with seven-day, single-use, hash-stored, revocable invitation links. Link delivery is manual; no email service is configured.
- Customer create/edit/delete, multi-line invoice create/edit/void, browser print/Save as PDF and financial balance validation.
- Manual partial payments, bank-linked partial reconciliation and reason-required non-destructive payment reversal. Reversal metadata remains in the payment history, while reversed amounts leave applied balances.
- Bank transaction create/edit/ignore/restore/delete safeguards, CSV imports, duplicate fingerprints and data-minimized import provenance.
- Currency-separated financial summaries, receivables ageing, itemized invoice CSV round-trip, transaction CSV export and workspace JSON backup/restore.
- GPG-encrypted full-Postgres backup/restore scripts and buyer-owned Docker/Caddy deployment.
- Custom real WebGL 3D geometry/particle scene plus CSS 3D depth/orbits, pointer response and reduced-motion support. No fabricated operational/customer/revenue figures are included.

## Automated verification

Production CI workflow includes a PostgreSQL 17 service and tests:
- Production dependency advisories and a CycloneDX production SBOM artifact.
- Prisma generation, strict TypeScript check and build.
- Clean database migration, migration idempotency and populated upgrade from the original schema, including legacy raw bank-row redaction.
- Pruned production Docker image boot and health/UI/API-origin checks.
- API integration tests for tenant isolation, role gates, authentication/session behavior, invitations, password change, invoice/payment/reversal, concurrent allocations, transaction lifecycle, CSV round-trip, multi-currency reports and backup/restore.
- Chromium browser acceptance tests for WebGL output and the user-facing registration → invoice → partial payment → manual bank transaction → confirmed reconciliation workflow.
- A separate live Render preview browser check for WebGL pixels and browser errors.

Verified full production pipeline before the browser-level E2E additions: commit `d09778211551797ee9141f065232f7ab5b63b215` completed successfully on 30 December 2026. New browser E2E checks and subsequent docs/preview changes are being re-run on the current branch head; do not substitute the earlier green run for the latest run.

## Deployment state

- Full-stack preview: https://ledgerlens-fullstack-preview.onrender.com
- Render Docker web service: `srv-dcqdcirl550s73befb2g`, Free plan, Singapore.
- Private PostgreSQL 17 preview database: `dpg-dcqdasg8v5cc738rtatg-a`, Free plan, Singapore; expires **29 January 2027**.
- Earlier static site remains separate at https://ledgerlens-asset.onrender.com.
- The preview uses a connected Render PostgreSQL database and auto-deploys commits from `main`. It is a disposable review instance only. Do not enter real customer financial data. No paid hosting resource is configured.
- A live-preview Chromium run at commit `1e95d52a7e1461c16e5d40ddde3ceaacc4969198` verified an actual WebGL renderer at 691×470 with 8,913 non-transparent pixels, working login/register tabs and hero navigation, and zero uncaught browser errors. The screenshot is retained as the `ledgerlens-live-preview-browser` CI artifact. The full production pipeline with the new authenticated UI E2E test is still being re-run; the earlier green API/Docker run is not a substitute for that latest result.

## Remaining production and sale gates

- [ ] Latest current-head production CI and browser E2E run must be green; attach exact run IDs and SHA.
- [ ] Latest main-branch commit must be live in Render preview; complete live API/WebGL/browser check after deployment.
- [ ] Clean buyer-controlled Docker Compose deployment with persistent PostgreSQL, real HTTPS, private DB network and proper secrets.
- [ ] Full UI/browser/device and mobile testing for imports, all CRUD paths, void/edit rules, partial payments, payment reversal, reports, exports and backup/restore.
- [ ] Concurrency testing for two simultaneous payment/reconciliation requests against the buyer's deployment.
- [ ] Full encrypted PostgreSQL backup and restore drill on a separate buyer-owned database.
- [ ] Independent penetration test and remediation; review auth, Origin protection, session behavior, rate limits, tenant boundaries, backup security, logs, dependency/container images and incident response.
- [ ] Accessibility review, load/performance testing and large CSV/import testing.
- [ ] Define data retention/deletion, privacy notices and data-processing terms in the buyer's jurisdictions.
- [ ] Complete source-code, contributor/contractor, font, image, icon, media and dependency licence/provenance review.
- [ ] Clear product name and trademarks in intended sale markets.
- [ ] Qualified legal review and signed outright IP assignment with a precise asset schedule and all rights/limitations recorded.

## Explicit limitations

No MFA, self-service password recovery, email verification, automated invitation email delivery, workspace ownership transfer, server-side PDF renderer, recurring invoice scheduler, tax engine, direct bank feed, automatic statement retrieval, funds transfer, payment processing, full general ledger or independent security certification is claimed. The audit table is stored in the same database and is not tamper-proof against a database administrator. Matching suggestions require human confirmation.

## Sale structure

Intended transaction: a **one-time outright transfer/assignment of only seller-owned transferable software IP/assets**, not a subscription, recurring SaaS revenue or per-copy license. The repository does not prove title. The buyer's deliverables, exclusions, third-party license obligations, contractor assignments, seller-reserved IP, transition support and acceptance criteria must be set out in the signed agreement after legal review.

No customers, revenue, profit, market traction, valuation, certification, regulatory approval or independent security review is claimed.
