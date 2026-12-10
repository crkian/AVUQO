## 8 December 2026 | Repeated benchmark acceptance and legacy drain verification

8 December 2026: full combined quality 48162777988 and secrets 48162777853 passed at ecc8380; all eight jobs including corrected native conversion 147819632965. Second matched synthetic benchmark 36,513 records, 16/16 exact results: baseline mean 2897.76ms, median 2897.33, p95 2913.72, max 2913.72; candidate mean 255.79ms, median 255.67, p95 256.67, max 256.70; 91.17% reduction, 11.33x; not measured production speed. Legacy drain patch context matches exactly once in current main and pinned base d798314, blob 26184e0, no normalization_version reference. Behavioral test 6ffce66 and isolated checkout CI job b0fba19 apply/check actual patch and exercise legacy worker with mocked database/source/credential/capture dependencies; pending CI, not a deployed test. Extended read-only preflight e093492 executed: 77 digest jobs, 0 binding mismatches, max 20050 rows, 1 pending (snapshot_ready 0/19952), 0 active leases, 0 unfinalized cron attempts, normalization_version absent, service grants present, unique owner. All five reviewed migration versions absent. Release order: separately approve and test scoped legacy bridge, pause new captures while normal resumes finish, verify previous deployment invocations quiesced (journal alone not sufficient), rerun preflight, install ordered version migrations, then deploy accepted combined worker with pause maintained until authorized compact rehearsal. Conversion SQL deployment separately gated by accepted release and production observation. No production modifications, deletion, release or rights change. Master PDF not freshly inspected. New CI pending.

## 8 December 2026 | Measured conversion improvement and legacy drain release prerequisite

8 December 2026 evening: matched synthetic benchmark at 242c995 native job 147282192560, quality 48009023838 failed only after benchmark due to fixture dollar delimiter; secrets 48009023777 and other seven jobs passed. 36,513 total/10,513 fresh records; exact result equality 16/16 slot+batch comparisons. Baseline mean 2852.52ms, median 2854.39, p95 2872.59, max 2888.24; candidate mean 254.99ms, median 254.94, p95 255.76, max 256.04; mean reduction 91.06%, 11.19x speed, synthetic only. Fixed malformed do delimiter 240573f, new CI pending. Fresh production read-only audit: 76 completed Pneus jobs, 1,507,437 records committed, one new snapshot_ready job 0/19,952, no active leases; original retryable cleared but migration remains blocked. Last 24h conversion 980 generic failures avg 8617ms, 274 no-current, 66 canonical-held. Main worker blob 26184e0 lacks independent capture pause and version column; draft requires migrated schema. Review-only legacy-compatible drain patch b7aa959 at docs/release/pneus-legacy-capture-drain.patch, not applied or tested against a deployed worker. Coordinated release requires validate and separately approve narrowly scoped bridge, pause new captures while draining existing job normally, confirm no in-flight capture and migration preflight, apply versioned migrations, deploy consolidated candidate only after full acceptance. Other retailer imports must continue; no global pause, no retention authorization or production mutations. Master PDF not re-inspected.

## 7 December 2026 | Versioned staging release interlock and production preflight

7 December 2026: full quality 47928704388 and secrets 47928704316 passed at 2f19c72 including read-only existing archive parity worker. Found existing pending migration supabase/migrations/20261201211500_pneus_versioned_staging.sql; production history confirms all four versioned Pneus migrations 20261201211500/20261202173000/20261202174000/20261202185500 absent. Read-only preflight: 73 digest-bound jobs, zero bad bindings, max 20,050 rows, one unfinished retryable job (10,250/19,929 committed, session incomplete, no lease), one owner; service grants verified, old digest-only unique index still present. Migration guard 529b9d3 uses 5s local lock timeout, journal exclusive lock and related table share locks, rejects unfinished jobs and historical mismatch before DDL; native rollback rehearsal 3710acd pending CI. Existing job must be completed normally, new captures stopped and workers coordinated before migration; do not force terminal state, delete rows, or deploy app first. 72 historical candidates remain metadata-only. No production changes or retention authorization. Master PDF not re-inspected this batch.

# Pneus version-aware staging candidate (1 December 2026)
PR #366, base 128b16d3f8d484bc0589eca4d7954812ba2c9d82.
Implemented candidate: exact-feed versioned journal identity, atomic staging RPC and worker integration, distinct digest recovery, behavioural decision regression. No production mutation or deployment. Native SQL, concurrent staging, full CI and authenticated supplier replay remain acceptance gates.
Rollback: stop private importer before any rollback. Retain schema and both historical versions; pre-version application must not be resumed with duplicate digests. Do not restore old unique index until a read-only duplicate check proves compatibility; never delete historical rows to force rollback. Use forward repair when duplicate versions exist.
Remaining: inspect rotation consumers, native database acceptance, full binding enforcement, catalogue and tyre public acceptance. No public admission or source rights change.


## 1 December 2026 | Pneus versioned staging native acceptance candidate

Version-aware staging candidate now aligns 100,000-row limit with worker and validates exact journal/archive/filename/session binding on inserts and updates. Native synthetic migration, idempotency, version isolation, private execute grants, failure rollback and two-session concurrency acceptance are included in the existing CI runner.

Both completed successfully; do not treat as new native fixture acceptance. Previous HEAD 5941a10b685c840f6588f39f9068b30683d7a1ef. No production mutation or deployment; PR 366 remains draft. Verify new native and quality jobs, actual service-role grants and historical binding compatibility before migration installation; archive rotation and supplier replay acceptance remain outstanding.


## 1 December 2026 | Pneus native acceptance and release preflight

Tested commit 756335ffff26fc9eb8ef26acbc92d8b8acef97b4: quality run 46751969528 and secrets run 46751969480 passed, including native PostgreSQL and two-session concurrency. Read-only live check: 49 snapshot jobs, zero binding mismatches, max 20,016 rows, one pending job, all required service-role grants present and one owner. Distinct digest recovery additionally validates journal normalization version before archive download, bounded cron diagnostic, read-only preflight query and regression contract.

Update all relevant permanent records and Development Register alongside implementation; consolidate related improvements on PR 366, release as a tested batch only. No production writes in this increment.

Verify new CI; resolve pending job safely, review compact shadow digest-only retention compatibility and supplier replay before coordinated migration/deploy. No retention deletion or public release authorised.


## 2 December 2026 | Pneus dual-normalization archive candidate

Offline compact evidence now carries explicit normalization versions and supports independent legacy/GBP v2 reconstruction from one physical digest. Cross-normalization retailer deltas are rejected. Synthetic round-trip and tampering tests added to existing CI suite. Durable compact DB remains dormant and digest-only; no storage cutover, deletion or publication authorised. Previous candidate 0ec486f passed quality and secrets workflows. Pending private job and wider supplier expansion remain outstanding. Keep consolidated PR 366 and update permanent records alongside implementation; new CI pending.


## 2 December 2026 | Compact v1 durable writer safety

Candidate migration preserves the digest-only dormant database pilot as legacy-only using exact journal/import/digest/count binding. GBP v2 is intentionally rejected by v1; the offline dual-version ledger remains available. No historical rewrite, deletion, grants, source cutover or public admission. Added native synthetic tests covering legacy compatibility, GBP v2 rejection, mismatched import rejection and private grants, wired into existing native CI. New CI and production migration acceptance pending. Full version-keyed durable writer, private import reconciliation and catalogue expansion remain outstanding. Batch release PR 366 only.


## 2 December 2026 | Durable version-keyed archive candidate

Added separate private version-keyed snapshot and membership tables, DBA-only begin/append/seal functions, exact journal/session/archive binding, normalized row parity, deferred seal and immutable membership guard. Existing v1 untouched. This is a full-row parity evidence candidate, not yet pooled compact storage; native tests, snapshot mutation guards, runtime replay and CI acceptance remain required. No migration applied, retention authorised or public release. Continue PR 366 as consolidated batch.


## 2 December 2026 | Versioned archive native acceptance candidate

Added snapshot sealing/immutability and membership insertion parity guards, plus native synthetic two-version round trip, tamper rejection and privilege checks in the existing CI runner. External rights predicate is stubbed in this fixture; real rights and supplier replay remain separate acceptance requirements. No production migration or storage cutover. Full-row storage remains an interim design, compact pooling outstanding. PR 366 consolidated only; latest CI not yet verified.


## 2 December 2026 | Versioned archive payload pooling

Candidate uses immutable SHA-256 keyed normalized-row payloads, independent SKU memberships and hash-verified reconstruction. Native fixture covers separate normalization payloads and reuse across SKUs. Whole-row pooling only; storage savings not measured. CI and real supplier replay pending. No production migration, retention or public publication; PR 366 consolidated only.


## 2 December 2026 | Terminal private import reconciliation

Candidate claim RPC now atomically reconciles already finished exact Pneus private imports with an expired/no active lease, validated source binding, matching record counts and review/excluded totals. Ordinary claim ceiling and source controls preserved; terminal-only repair can recover exhausted attempts without reopening imports. Worker returns terminal outcome without reappend or download and resumes by committed row count rather than rounded chunk capacity. Native acceptance and live read-only reconciliation preflight still required. No production mutation or deployment. PR 366 consolidated batch.


## 2 December 2026 | Native terminal reconciliation acceptance

Added isolated PostgreSQL fixture exercising the actual candidate claim RPC with expired and active leases, exhausted retries, emergency stop, invalid row parity, terminal journal recovery, repeat rejection and role grants. Hardened null handling for request and checkpoint validation. Fixture is wired into native CI, not yet executed or accepted. No live mutation or deployment; batch PR 366 only. Real pending job preflight and wider retailer coverage remain outstanding.
