# Security Policy

Last reviewed: 30 December 2026. LedgerLens is a pre-release self-hosted financial records app, not an independently audited or certified service.

## Current protections

Bcrypt password hashing with a 12-character minimum, PostgreSQL-backed sessions, session regeneration on authentication, HTTP-only SameSite cookies, production Secure cookies, same-origin Origin validation with required Origin for unsafe methods, Helmet security headers, same-origin-only external-script CSP, Zod request validation, escaped UI output, organization-scoped data, allowlisted bank-import provenance (no arbitrary raw CSV row retention; legacy rawData redaction migration), role-gated privileged actions, financial invariants, checksummed SQL migrations and GnuPG authenticated AES-256 backups are implemented. These are code-level protections, not a security certification.

## Safe use

- Evaluate with synthetic or redacted data.
- Keep the browser and operating system updated.
- Protect access to the device and browser profile.
- Export backups and store them securely.
- Do not treat matching suggestions as authoritative accounting records.
- Do not store real customer data in the Render Free preview; its Postgres database expires 29 January 2027.
- Do not upload credentials, secrets, or data you are not authorized to process.

## Reporting a vulnerability

There is no dedicated security response team or guaranteed response-time commitment at this stage. For a private report, contact the repository owner through GitHub's private vulnerability reporting feature if enabled, or open a minimal public issue without including personal, financial, or secret information.

Please include affected version/commit, impact, and safe reproduction steps. Do not access, modify, or disclose other people's data.

## Verification status

No independent penetration test or third-party security certification is claimed. The application audit trail is stored in the same database and is not tamper-proof against DB administrators. No MFA, email verification, password recovery, actual invitation delivery, account lockout, immutable external audit sink or managed secrets rotation is implemented. In-process rate limiting is not distributed abuse protection. The product must not be marketed as audited, certified, or enterprise-secure unless such work is completed and evidence is available.
