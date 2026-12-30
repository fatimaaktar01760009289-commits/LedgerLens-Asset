# LedgerLens — Seller Readiness

Status: PRE-RELEASE SOFTWARE ASSET — NOT YET APPROVED FOR PRODUCTION USE  
Review date: 2026-12-30

## Current implementation

The repository now contains a PostgreSQL/Prisma data model and initial versioned migration; Express API; PostgreSQL-backed sessions; owner registration/login/logout; workspace switching; organization-scoped customer/invoice/transaction/payment APIs; partial payments; currency and balance guards; duplicate transaction fingerprints; CSV import; human-confirmed reconciliation; reports; CSV export; workspace JSON backup/restore; role-gated audit and backup operations; Docker Compose; optional Caddy HTTPS; encrypted PostgreSQL backup/restore scripts; and PostgreSQL HTTP integration tests.

The browser interface has been changed to call the authenticated API instead of using localStorage. Its 3D scene uses a custom WebGL wireframe torus plus CSS 3D depth and motion; reduced-motion preferences are respected. No fictional customer, transaction, revenue, or growth data is included.

## Deployment state — important

- Public URL: https://ledgerlens-asset.onrender.com
- Existing Render service is configured as a Static Site, not an Express web service.
- A static host cannot run the PostgreSQL-backed API. The current public URL is therefore a visual/static preview only until a buyer-owned or approved full-stack deployment is configured.
- A free Render Postgres preview database exists in Singapore and expires on 29 January 2027. It is not production storage. No paid service or resource has been created.
- The current repository code has not yet been proven by a successful live staging deployment or completed independent validation.

## Required before production sale/launch

- [ ] Verify GitHub Actions run and obtain a passing result for TypeScript, build, migrations, frontend syntax and PostgreSQL integration tests.
- [ ] Run the Docker Compose app against PostgreSQL 17 in a clean environment.
- [ ] Perform browser/device testing of registration, session lifecycle, invoices, CSV import, partial payments, reconciliation, exports, backup and restore.
- [ ] Perform concurrency tests for two simultaneous payments/reconciliation attempts.
- [ ] Complete an independent security review and fix findings; assess CSRF/session fixation, auth throttling, password policy, privilege boundaries, tenant isolation, backup security, dependency vulnerabilities, logging and incident response.
- [ ] Add account verification/recovery and MFA if the intended buyer/market requires them.
- [ ] Complete accessibility, performance and large-import testing.
- [ ] Execute an encrypted PostgreSQL backup and restore drill on a separate database.
- [ ] Confirm data retention, privacy, deletion and operator procedures.
- [ ] Review every code, font, visual, media and dependency license and establish seller title/provenance.
- [ ] Clear the LedgerLens name and relevant trademarks in target markets.
- [ ] Obtain qualified legal advice and execute a signed outright IP assignment with a precise asset schedule.

## Known functional/product exclusions

No MFA, self-service password reset, email verification, email invitations, invoice PDF renderer, scheduled recurring invoices, tax logic, direct bank connections, payment processing, automatic statement fetching, general-ledger accounting, or independent security certification is claimed. Matching suggestions are not authoritative and always require human confirmation.

## Sale boundaries and commercial model

The intended transaction is a one-time outright sale and assignment of only the rights the seller owns and may lawfully transfer. It is not a subscription, recurring revenue, or per-copy license. Third-party dependencies and assets retain their own license conditions. Personal hosting/GitHub/vendor accounts are excluded; the buyer deploys under buyer-controlled accounts. This repository and these notes do not themselves prove title or transfer intellectual property.

No customers, revenue, profit, traction, certification, compliance status, or security audit results are claimed.
