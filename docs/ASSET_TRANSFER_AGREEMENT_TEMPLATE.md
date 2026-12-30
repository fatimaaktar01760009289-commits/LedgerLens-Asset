# LedgerLens — Outright Software Asset Transfer Agreement (Template)

> **Draft template only — not legal advice, not signed, and not proof of ownership.** Have qualified counsel in the seller's and buyer's relevant jurisdictions review this document, the IP chain of title, enforceability, privacy obligations and tax treatment before signing. Complete every bracketed field and attach the exact asset schedule. Do not promise rights the seller does not own or cannot lawfully assign.

## 1. Parties and effective date

This Outright Software Asset Transfer Agreement ("Agreement") is made on [effective date] by:

- **Seller:** [full legal name, address, legal entity / registration number].
- **Buyer:** [full legal name, address, legal entity / registration number].

The parties agree that the transaction is a **one-time outright assignment of transferable rights listed in this Agreement**, not a subscription, recurring service, SaaS revenue arrangement or per-copy licence.

## 2. Assets being transferred

Subject to payment and the conditions in this Agreement, Seller assigns to Buyer all of Seller's right, title and interest, to the extent owned and transferable, in the assets itemized in **Schedule A (Transferred Assets)**, including the source-code contributions, product-specific documentation, product-specific original design files and related seller-owned transferable intellectual-property rights expressly listed there.

Schedule A should specify at minimum:
- Exact product/repository name, URL, branch, release commit SHA and source archive hash.
- Source files, database schema and migration files, frontend assets, WebGL scene source, tests, deployment configuration, scripts and documentation included.
- Any product-specific domain, trademark, logo, design file or other asset included—only if separately identified and legally owned by Seller.
- Any third-party or contractor contribution and the written evidence establishing Seller's right to assign it.
- Any known defects, limitations, open issues and accepted exceptions.

A GitHub repository transfer or a branch invitation alone is not a substitute for the executed IP assignment or the asset schedule.

## 3. Consideration and completion

The total one-time consideration is [currency and amount], payable by [payment method] on [date / escrow arrangement]. The transfer becomes effective only when [cleared funds / escrow release / other agreed condition] occurs and both parties sign this Agreement.

No recurring subscription, SaaS fee, per-user fee or per-copy royalty is created by this Agreement unless expressly and separately stated in a signed amendment.

## 4. Seller representations — limited to verified facts

Seller represents, to Seller's knowledge and subject to the exceptions in Schedule B, that:
- Seller has authority to enter into this Agreement.
- Seller owns or is authorized to assign the specific transferable rights expressly listed in Schedule A.
- Seller has disclosed known third-party licences, contractor contributions, material security findings and known limitations in Schedule B.
- Seller has not intentionally included passwords, API keys, personal secrets or unrelated personal data in the handover.

Do not state that the product is secure, certified, compliant, production-ready, free of defects, profitable or independently audited unless supported by specific, current evidence and expressly accepted by counsel.

## 5. Third-party and open-source materials

Third-party packages, fonts, libraries, icons, media, tooling, hosted services and other materials are **not assigned as Seller-owned IP** where Seller does not own them. They remain governed by their respective licences, terms and restrictions.

Schedule B must identify known dependencies and third-party assets, their versions and applicable licence notices. Buyer is responsible for reviewing licence compatibility and continuing to comply with applicable terms. The assignment does not remove any third-party attribution, source-disclosure, notice, copyleft or other licence obligation.

## 6. Express exclusions

Unless a specific asset is expressly included in Schedule A and legally transferable, the following are excluded:
- Seller's personal or organisation GitHub, Render, cloud, email, payment-provider, banking, domain registrar, social-media or other vendor accounts.
- Seller's personal credentials, authentication factors, API keys, secrets, billing accounts and identity.
- Third-party services, provider accounts, data or intellectual property that Seller does not own.
- Customer, employee or third-party personal data, unless separately and lawfully transferred under a documented data-processing / privacy arrangement.
- Any asset, brand, domain, trademark, patent, copyright or design not expressly itemized in Schedule A.
- Seller's unrelated software, general-purpose tools, pre-existing know-how and materials expressly reserved in Schedule B.

Buyer will deploy the transferred source on Buyer-controlled infrastructure and create Buyer's own accounts, credentials, domains, secrets and service agreements.

## 7. Delivery and acceptance

Seller will provide the deliverables listed in Schedule A, together with the handover package described in Schedule C. Buyer will have [number] calendar days after delivery to complete the acceptance tests in Schedule D and report reproducible failures in writing.

The parties will specify whether each test is:
- Passed and evidenced by a named CI run, release SHA or staging test record;
- Failed, with the failure and agreed remedy;
- Not run / not verified; or
- Waived by Buyer in writing.

A passing automated test suite is not an independent penetration test, regulatory certification, legal compliance opinion or guarantee of fitness for a particular accounting/tax jurisdiction.

## 8. No unsupported commercial claims

Unless separately evidenced and expressly warranted in Schedule B, Seller makes no representation concerning customer count, revenue, profit, market share, valuation, contracts, retention, growth, uptime, regulatory approval, certification, security audit, compatibility with a specific bank or tax/accounting system, or guaranteed commercial results.

## 9. Confidentiality, personal data and security

The parties will document any confidential information or personal data separately where required by law. No real customer data should be used as a sales demo or included in the repository. Before production use, Buyer should rotate all secrets, configure access controls, review logs, perform a backup-and-restore drill and have the product independently assessed.

## 10. Further assurances and transition

For [number] days after completion, Seller will provide [clearly bounded transition support / no support] as stated here: [scope, hours, rate if any, start/end date]. Additional paid support requires a separate written agreement. Seller is not required to transfer personal vendor accounts or credentials.

## 11. Liability, warranties and governing law

The parties and their counsel must complete negotiated provisions for warranty scope, indemnities, limitation of liability, remedies, dispute resolution, governing law, venue, severability, entire agreement and amendments. Do not use a generic online clause without jurisdiction-specific legal review.

## 12. Signatures

**Seller**

Name: ______________________________  
Title (if applicable): __________________  
Signature: ___________________________  
Date: _______________________________

**Buyer**

Name: ______________________________  
Title (if applicable): __________________  
Signature: ___________________________  
Date: _______________________________

---

## Schedule A — Transferred assets

| Item | Exact identifier / version / SHA | Included? | Ownership evidence / exception |
|---|---|---|---|
| Source repository | [URL + commit SHA] | [Yes/No] | [evidence] |
| Backend source and API | [paths + SHA] | [Yes/No] | [evidence] |
| Frontend source and WebGL scene | [paths + SHA] | [Yes/No] | [evidence] |
| Database schema and migrations | [paths + SHA] | [Yes/No] | [evidence] |
| Automated tests and CI workflows | [paths + run IDs] | [Yes/No] | [evidence] |
| Docker / deployment / backup scripts | [paths + SHA] | [Yes/No] | [evidence] |
| Buyer documentation / runbook | [paths + SHA] | [Yes/No] | [evidence] |
| Domain / mark / logo / design assets | [exact details] | [Yes/No] | [registration or title evidence] |
| Other product-specific works | [details] | [Yes/No] | [evidence] |

## Schedule B — Disclosures and exclusions

- Known third-party packages / licences: [attach dated dependency inventory and licence report].
- Fonts, icons, stock media, images and external assets: [identify each and licence].
- Contractor / employee / contributor work: [identify each and attach assignment or permission].
- Product limitations, bugs and unverified claims: [attach current SELLER-READINESS.md].
- Known security findings and audit status: [attach dated report; do not claim no vulnerabilities without evidence].
- Reserved Seller materials and excluded accounts: [list].
- Customer or personal data included: [normally none; otherwise describe lawful basis, notice, minimisation, contract and transfer mechanism].

## Schedule C — Handover deliverables

- Repository archive and selected commit SHA.
- README, deployment guide, operations and backup/restore runbook.
- Environment-variable inventory without live secret values.
- Database schema, versioned migrations and migration history notes.
- CI run links, test report and explicit list of tests not run.
- Dependency and licence inventory, notices and SBOM where available.
- Security policy, threat model, known limitations and incident contacts.
- Buyer-created account / DNS / infrastructure setup checklist.

## Schedule D — Acceptance evidence

| Test | Evidence (run ID / SHA / result) | Status | Waiver / defect |
|---|---|---|---|
| Clean PostgreSQL migration and rerun | [link] | [Pass/Fail/Not run] | |
| Production Docker image boot / health | [link] | [Pass/Fail/Not run] | |
| Auth, session, password and tenant isolation | [link] | [Pass/Fail/Not run] | |
| Customer and team invitation lifecycle | [link] | [Pass/Fail/Not run] | |
| Itemized invoice create/edit/void/PDF print | [link] | [Pass/Fail/Not run] | |
| Partial payment / reversal / audit trail | [link] | [Pass/Fail/Not run] | |
| Duplicate detection and bank CSV import | [link] | [Pass/Fail/Not run] | |
| Reconciliation, currencies and ageing reports | [link] | [Pass/Fail/Not run] | |
| CSV round-trip, formula safety, JSON backup/restore | [link] | [Pass/Fail/Not run] | |
| Encrypted PostgreSQL restore drill | [link] | [Pass/Fail/Not run] | |
| Browser accessibility, mobile and WebGL verification | [link] | [Pass/Fail/Not run] | |
| Independent security review | [report] | [Pass/Fail/Not run] | |
