# LedgerLens — Buyer Acceptance and Operational Handover

This checklist is intended for a buyer deploying the source on buyer-controlled infrastructure. The Render Free preview is temporary (database expiry 29 January 2027) and must not be used for real customer financial information.

## 1. Before acceptance
- Record repository URL and exact commit SHA delivered.
- Download an immutable source archive and record its SHA-256.
- Review all contributors and obtain assignments/permissions for seller-owned code.
- Generate a complete dependency inventory, open-source licence report and SBOM; review fonts, icons, media and other assets separately.
- Read README.md, SECURITY.md, SELLER-READINESS.md and docs/THREAT_MODEL.md.
- Review known exclusions (MFA, password reset, email verification, email delivery, owner transfer, direct bank feeds, payment processing, tax engine, statutory ledger, independent security certification).
- Verify that no customer records, live secrets, tokens, test passwords or third-party credentials are in the handover.

## 2. Buyer-owned deployment
- Create buyer-owned cloud/server, DNS, repository mirror, database, backup storage and monitoring accounts.
- Configure unique long random POSTGRES_PASSWORD and SESSION_SECRET values; keep them out of Git.
- Set production APP_ORIGIN to the exact HTTPS origin, NODE_ENV=production and COOKIE_SECURE=true.
- Keep PostgreSQL private and expose only the HTTPS app/reverse proxy.
- Deploy with Docker Compose and Caddy or an independently reviewed hosting equivalent.
- Confirm migrations apply and the app health endpoint reports the database as healthy.
- Register the first buyer-owned workspace OWNER; remove all temporary preview/demo accounts if any.
- Confirm no paid service or third-party integration is enabled without explicit buyer approval.

## 3. Functional acceptance
- Create two customer accounts and verify create/edit/delete protections.
- Issue a multi-line invoice, edit line descriptions and quantities, print to PDF, then verify the calculated amount.
- Verify draft/issued/partial/paid/overdue/void state transitions.
- Confirm paid invoices cannot be voided before payments are reversed.
- Import a bank CSV with duplicate and invalid rows; inspect row-level results.
- Confirm duplicate fingerprint handling and currency mismatch rejection.
- Apply partial manual and bank-linked payments; attempt overpayment and concurrent allocation.
- Reverse an allocation and confirm original history, actor, time and reason remain visible while balances recalculate.
- Confirm ignored transactions never appear in matching suggestions and cannot accept allocations.
- Reconcile by invoice reference/name/amount; inspect every suggestion before confirming.
- Review currency-separated reports and receivables ageing.
- Export invoice/transaction CSV; verify spreadsheet formula neutralization and itemized invoice round-trip semantics.
- Confirm paid/partial CSV rows without allocation history are rejected and use the JSON backup for complete payment history.
- Create a JSON workspace backup, restore into a non-production test workspace, and compare customers, line items, invoices, transactions and reversal history.
- Create an encrypted full PostgreSQL backup and rehearse a restore to a separate database.

## 4. Access-control and security acceptance
- Verify OWNER, ADMIN and MEMBER roles for all routes.
- Verify cross-tenant reads/writes, guessed identifiers, missing/foreign Origin, session expiry, password change and session revocation.
- Test invite-token hash storage, one-time use, expiration and revocation.
- Confirm account recovery and MFA limitations are acceptable; add these controls before onboarding sensitive/regulated workloads where required.
- Run independent penetration testing, dependency and container scans, performance testing and accessibility testing.
- Review audit-log permissions; the in-database audit log is not tamper-proof against DB administrators.
- Define retention, deletion, privacy notices, incident response, monitoring and backup key custody.

## 5. Final acceptance record
Record: commit SHA, deployment ID, DB migration state, browser/device matrix, CI run links, backup/restore evidence, security report, known limitations accepted, open defects, and signed acceptance date.

A green CI badge or successful WebGL screenshot alone is not production certification.
