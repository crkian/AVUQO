# eBay production compatibility baseline | 2026-12-10

Read-only production catalog metadata, not a schema archive or release authorization. Reviewed exact nine pending migration files at d649d6e. All 20 scoped relations have RLS enabled, none FORCE RLS. Includes four installed foundation equivalents and the new Awin RESTRICT relationship. No row data or secrets collected.

| Relation | Columns | Constraints | Indexes | User triggers | Policies |
|---|---:|---:|---:|---:|---:|
| analytics_events | 9 | 4 | 1 | 0 | 0 |
| attribution_events | 14 | 6 | 2 | 0 | 4 |
| availability | 10 | 2 | 2 | 0 | 1 |
| awin_offer_release_reviews | 11 | 7 | 2 | 0 | 0 |
| awin_release_audit | 10 | 5 | 2 | 0 | 0 |
| awin_shopping_release_reviews | 12 | 9 | 1 | 0 | 0 |
| click_events | 10 | 3 | 2 | 0 | 0 |
| deal_scores | 11 | 6 | 3 | 1 | 1 |
| ebay_account_item_links | 6 | 6 | 5 | 2 | 0 |
| ebay_deletion_receipts | 8 | 9 | 6 | 5 | 0 |
| ebay_partial_erasure_audit | 8 | 7 | 2 | 0 | 0 |
| offers | 25 | 7 | 7 | 2 | 1 |
| price_history | 10 | 5 | 3 | 1 | 1 |
| product_matches | 12 | 5 | 3 | 1 | 4 |
| promotion_candidates | 21 | 7 | 4 | 0 | 4 |
| published_deals | 18 | 6 | 2 | 0 | 2 |
| source_ingestion_items | 10 | 4 | 3 | 1 | 1 |
| sources | 17 | 3 | 3 | 2 | 4 |
| user_feedback | 8 | 4 | 1 | 0 | 2 |
| watch_events | 6 | 3 | 2 | 0 | 1 |
| Total | 236 | 108 | 56 | 15 | 26 |

All ten quality/security checks at d649d6e passed (quality run 48413885100, secrets 48413885088). The nine-only synthetic replay is not equivalent to a complete production archive restore. Preserve all 14 offer FKs (9 cascade, 4 set null, 1 restrict). Full definitions, dependency closure, ACLs, extensions and effective runtime behavior remain to be rehearsed using a private schema-only archive. Do not install or enable eBay before independent approval and provider access. No production DDL/DML, no historical deletion, no new spend.
