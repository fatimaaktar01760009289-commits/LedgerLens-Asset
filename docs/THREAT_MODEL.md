# LedgerLens Threat Model

Status: initial engineering threat model; requires review before production.

## Assets and trust boundaries
Assets: account credentials (stored as bcrypt hashes), authenticated sessions, organization membership, customer and invoice data, bank transaction imports, payment allocations, exports/backups, and audit events.

Trust boundaries:
1. Browser to same-origin HTTPS application.
2. Application API to PostgreSQL over the private network.
3. Operator access to host, database and encrypted backup files.
4. User-controlled CSV/JSON imports and user-entered record fields.

## Threat scenarios and current controls

| Threat | Current control | Remaining risk |
|---|---|---|
| Cross-organization data access | Active organization is resolved from the authenticated session and membership is checked per request; organization filters are applied to data queries; integration test covers two tenants | Requires broad route-by-route security tests and independent review |
| Password exposure | bcrypt password hashing; minimum 12 characters; generic login failure response | No MFA, password reset, email verification or account-level lockout |
| Session theft/fixation | Session regeneration on register/login; PostgreSQL-backed session storage; HTTP-only, SameSite=Lax cookies; production secure-cookie requirement; 8-hour expiry | No device/session management UI; TLS and host security are deployment responsibilities |
| Cross-site request forgery | State-changing browser requests require an Origin header and exact same-origin comparison; no permissive CORS | Origin validation is not a general CSRF proof for non-browser clients; browser-specific CSRF validation and independent review still required |
| Input injection / XSS | Zod validation, escaped output, Helmet CSP, same-origin external /app.js script, and no arbitrary HTML rendering of imports | Inline style allowance remains; browser DOM-sink and printable invoice path review still required |
| Duplicate bank imports | Organization-scoped SHA-256 fingerprint unique index includes date, normalized description, amount, reference and currency | Banks may export varying descriptions/references; no fuzzy duplicate adjudication |
| Double allocation / overpayment | Decimal money fields, cent precision checks, invoice/transaction balance checks, currency match, serializable transactions, unique constraints | Needs concurrency/race tests and accounting review |
| Malicious or corrupt backup | Versioned schema, organization-scoped restore, ID/reference validation, financial invariant checks; PostgreSQL backup uses GnuPG symmetric AES-256 | Restore is destructive within selected workspace; off-host key management and restore drills remain operational tasks |
| Unauthorized privileged actions | OWNER/ADMIN checks; only OWNER may grant ADMIN/remove members; membership verified on every request; tenant isolation | Invitation links are single-use, expiring and stored as token hashes; there is no automated email delivery or owner transfer. Role-permission matrix and wider negative tests still required |
| Audit tampering | Application records selected actions | Audit records are not cryptographically chained or externally immutable; DB operator can alter them |

## Security verification still required
- Independent penetration test and remediation.
- CSRF/XSS/session fixation review with browser automation.
- Concurrency tests that attempt simultaneous payments against the same invoice and bank transaction.
- Fuzzing and limits for malformed/large CSV and JSON imports.
- Dependency, container image and host vulnerability scanning.
- Backup confidentiality, tamper detection and full restore drill, including reversed allocation rows.
- Access-control review for every API route and each role.
- Incident response, data retention/deletion and privacy review.

## Safe testing scope
Test only a local/staging instance and data that the tester owns or is explicitly authorized to assess. Never run proof-of-concept payloads against another party's system.
