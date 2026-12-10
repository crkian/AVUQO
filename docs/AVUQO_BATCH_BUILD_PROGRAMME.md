# AVUQO batch build programme — 2026-12-10
Owner direction: batch builds. Consolidate meaningful feature work, native acceptance and handovers; do not substitute repeated status audits for implementation. Based on Master Product & Build Specification sections 3–16, with engineering grouping proposed here.
## Active delivery tracks
| Batch | Scope | Acceptance |
|---|---|---|
| 01 | Compact-first storage, Pneus tyres, recovery | Native parity, no historical loss, measured storage and ingestion costs, isolated release |
| 02 | Shopping expansion, existing retailer conversion and publication | Exact evidence retained, native throughput and concurrency tests, public coverage by retailer |
| 03 | eBay and other networks | Provider permissions, privacy gates, secure schema-only rehearsal, no activation without authorization |
| 04 | Shopping UX and discoverability | Category and navigation route coverage, mobile, public eligibility, search and SEO |
| 05 | Autopilot and Control Centre | Exception visibility, controls, monitoring, analytics and cost limits |
| 06 | Intelligent comparisons and wider product | Score, watches, household, groceries, travel, promotion and personal intelligence aligned with specifications |
## Delivery rules
- Work across independent tracks when external prerequisites block one. Each batch should include substantive code, tests, and an evidence handover.
- Keep draft candidate PR separate from production; no implied deployment, provider activation, historical deletion or new spend.
- Preserve exact rights, currency, evidence, privacy and emergency controls. Distinguish active offers, approved reviews and publicly visible products.
- Do not repeat passed acceptance unless code or relevant live state changes.
## Starting checkpoints
- PR #366; shopping checkpoint candidate ac0a706 (native tests pending).
- Independent retail conversion migration installed 20261209213258; synthetic 9.41x improvement, not measured live throughput.
- eBay green development checkpoint e445307; actual private archive and production API provider permissions outstanding.
- Pneus pause bridge isolated preview only; no production pause or compact migration authorized. Last storage baseline 8.08 GB; synthetic compact savings not production savings.
- First delivery group: finish native storage and shopping checkpoint acceptance, resolve migration replay correctness, and verify public category coverage. Record each actual result, unresolved blocker and release boundary.
