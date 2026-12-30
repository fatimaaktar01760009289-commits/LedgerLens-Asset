# Security Policy

Last reviewed: 2026-12-30

## Current security posture

LedgerLens currently runs as a static, client-side application. It has no application login, backend API, payment processing, or server-side customer database. Its primary sensitive-data boundary is the user's browser profile and exported files.

The source includes HTML escaping for user-supplied text rendered into tables. This is a useful defensive measure, not proof that the application is vulnerability-free.

## Safe use

- Evaluate with synthetic or redacted data.
- Keep the browser and operating system updated.
- Protect access to the device and browser profile.
- Export backups and store them securely.
- Do not treat matching suggestions as authoritative accounting records.
- Do not upload credentials, secrets, or data you are not authorized to process.

## Reporting a vulnerability

There is no dedicated security response team or guaranteed response-time commitment at this stage. For a private report, contact the repository owner through GitHub's private vulnerability reporting feature if enabled, or open a minimal public issue without including personal, financial, or secret information.

Please include affected version/commit, impact, and safe reproduction steps. Do not access, modify, or disclose other people's data.

## Verification status

No independent penetration test, formal threat model review, dependency audit, or third-party security certification is claimed. The product must not be marketed as audited, certified, or enterprise-secure unless such work is completed and evidence is available.
