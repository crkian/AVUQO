# Pneus version-aware staging candidate (1 December 2026)
PR #366, base 128b16d3f8d484bc0589eca4d7954812ba2c9d82.
Implemented candidate: exact-feed versioned journal identity, atomic staging RPC and worker integration, distinct digest recovery, behavioural decision regression. No production mutation or deployment. Native SQL, concurrent staging, full CI and authenticated supplier replay remain acceptance gates.
Rollback: stop private importer before any rollback. Retain schema and both historical versions; pre-version application must not be resumed with duplicate digests. Do not restore old unique index until a read-only duplicate check proves compatibility; never delete historical rows to force rollback. Use forward repair when duplicate versions exist.
Remaining: inspect rotation consumers, native database acceptance, full binding enforcement, catalogue and tyre public acceptance. No public admission or source rights change.


## 1 December 2026 | Pneus versioned staging native acceptance candidate

Version-aware staging candidate now aligns 100,000-row limit with worker and validates exact journal/archive/filename/session binding on inserts and updates. Native synthetic migration, idempotency, version isolation, private execute grants, failure rollback and two-session concurrency acceptance are included in the existing CI runner.

Both completed successfully; do not treat as new native fixture acceptance. Previous HEAD 5941a10b685c840f6588f39f9068b30683d7a1ef. No production mutation or deployment; PR 366 remains draft. Verify new native and quality jobs, actual service-role grants and historical binding compatibility before migration installation; archive rotation and supplier replay acceptance remain outstanding.
