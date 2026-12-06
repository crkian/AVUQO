## 6 December 2026 | Shared compact payload implementation

6 December 2026: universal compact payload primitives f33f3df; 501-observation reconstruction, scope isolation, invalid-input and synthetic size regressions 3188e45; wired into existing recovery CI 0d8f58b. Latest combined quality and secrets passed at 9618c89 (47709784710/47709784798); new tests pending. Read-only dependency audit found cascade edges from feed_import_runs to feed_import_records, sources/source_sync_runs to source_ingestion_items, and source_ingestion_items to ebay_account_item_links; preserve reviewer references and privacy mappings. Repeatable 1% page sample of general ingestion: 2442 rows, 2276 distinct source record IDs, 2442 distinct raw and normalized MD5 fingerprints each, mean stored payload sizes 1408 and 2142 bytes respectively. Sample is not population estimate or deletion authority. Next: explicit general Awin and ingestion adapters, durable writer and complete genuine snapshot parity; no production mutations or retention decisions.

## 6 December 2026 | Universal compact storage audit

Owner-confirmed universal compact storage across all supplier and operational pipelines. Read-only production audit 2026-12-06: feed_import_records 4,771,020,800 bytes (estimated 1,580,952 live rows), source_ingestion_items 1,299,652,608 bytes (263,003 estimated rows), combined 6,070,673,408 bytes; physical footprint not proven reclaimable. Import register Pneus 69 runs/1,348,504 declared excluded rows; Tooled Up 84,284; Craft Buddy 69 runs/69,664; Tyres UK 31,372; Cadbury 20,645; Mozillion 5,883. General ingestion retains raw and normalized JSON. Boolean callback build correction committed 8b855b6; CI pending. No production mutations, deletion or cutover. Next audit dependencies and repeated payloads, develop universal compact contracts, test parity and staged source cutover.

See `docs/AVUQO_UNIVERSAL_STORAGE_LIFECYCLE_2026-12-06.md`.

# AVUQO universal compact storage and data lifecycle

Owner direction, 6 December 2026. Required across AVUQO, not just tyres. Planned architecture; no production change or deletion authorised by this document.

## Release sequence
1. Repair current PR #366 TypeScript build failure; retain all safety gates.
2. Inventory all supplier ingestion paths, raw archives, staging tables, canonical offers/products, observations, logs, analytics, indexes and object storage. Measure physical bytes including indexes/TOAST, growth, duplicate content, retention constraints and dependencies. Do not assume all stored data is waste.
3. Extract reusable compact manifest, deterministic digest, checkpoint, receipt, concurrency and recovery contracts from Pneus; keep source-specific adapters and identity/rights rules. Test cross-batch duplicates, conflicting identities, incomplete snapshots, retries, concurrent workers, unchanged refreshes and permission revocation.
4. Prioritise large Awin feeds, Tyres UK and Pneus, then all remaining retailer/API adapters; include future eBay, grocery, travel and service integrations with domain-specific identity and retention. No parallel catalogue.
5. Stream bounded batches; reject invalid records before durable catalogue writes; retain bounded reason counts and necessary quarantined evidence. Exact duplicate payloads may reuse content subject to licence/privacy boundaries. Store one current offer per source identity; canonical product matching must distinguish variants. Unchanged observations update freshness without redundant price history; preserve genuine price/availability transitions and independent observation evidence where necessary. Never expire missing items on partial snapshot.
6. Run shadow reconstruction and parity for genuine authorised snapshots, measure bytes and throughput, test rollback and negative permissions. Cut over per source behind flags only after acceptance. Keep public admission, GBP, stock, exact links and owner controls unchanged.
7. Propose explicit retention schedules by data class and provider terms; preserve legal, audit, privacy, price-history and unresolved exception requirements. Reclaim historical data only after verified recoverability, dependency checks, backup/restore rehearsal and separate approval. Batch reclamation and distinguish logical deletion from physical disk recovery.
8. Apply retention and aggregation to operational logs, analytics, failed jobs and temporary artifacts; preserve authoritative commercial/security/audit evidence. Monitor storage budget, growth, dedup ratio, quarantine counts, freshness and failures in existing Control Centre.

## Current evidence
PR #366 at de3b020: compact synthetic recovery/native checks and lint passed; build failed at app/api/internal/awin-pneus-private-import/route.ts:301 due to inferred literal true callback. General Awin batch normalizer already validates and detects within-batch duplicate IDs; universal storage efficiency unverified. No live database audit or production storage cutover in this update. Keep all existing handovers and project registers aligned; no merge until combined acceptance. Dependency audit warning (7 moderate, 1 critical) requires separate triage.
