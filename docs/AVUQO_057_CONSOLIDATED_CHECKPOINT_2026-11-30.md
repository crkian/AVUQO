## 30 November 2026 | Live 26-programme backend reconciliation

## Pneus GBP v2 implementation and acceptance (30 November 2026)

Owner-confirmed GBP-first policy applies across AVUQO. Exact Awin 15236:26513 new private snapshots default omitted/blank currency to GBP; explicit foreign currency remains excluded. Version bound to import filename and digest prefix; historical normalization and archive replay retained. No public offer or image rights granted. Worker, archive replay and recovery implemented; previous CI 46521115223 passed including build, lint and synthetic PostgreSQL. Extended GBP deterministic replay test e3e82a2b3cd11cb51b84c7b5bd1e623791e84885: workflow 46521767926 cancelled overall, archive/rotation job 142212288524, build, native synthetic PostgreSQL and deployment filter passed; lint cancelled. Secrets 46521768240 passed. Live append interface inspected, dedicated transactional GBP fixture not yet executed. Historical 880422 records, 21621 distinct SKUs, latest observed feed count 19490; no fresh authenticated GBP import. Same-digest historical job dedup still needs resolution. No DB mutation or production application release. Next: dedicated transactional fixture, fresh authenticated refresh, exact identity/rights gates, wider GBP coverage. Batch related changes, tests and evidence in existing consolidated PR #366.


## 30 November 2026: production tyre digest reader installation

Production Supabase migration `20261130202556` installed from repository `20261130192249_tyre_current_digest_read_plan.sql`; do not replay before history reconciliation. Three readers verified optimised, service-role only, original security modes preserved. Full-row parity 49 name results, 49 price-low second page, 29 brand facets, 592 size facets, zero differences. Candidate warm plan times 113 ms / 1.22 s / 1.25 s; earlier exact search 3.62 s. Post-install counts 49/29/592. Public tyre shop rendered 48 verified listings and showroom rendered; interactive/mobile checks outstanding. Manual rollback: `docs/rollback/20261130_tyre_current_digest_read_plan_rollback.sql` at `695680971ca5f0ec35a24acc29f67725cecbc9ba`. No application deployment. Next: reconcile migration history, Pneus authenticated GBP and exact variant evidence, wider inventory and combined release acceptance.


Guarded Supabase transaction inserted five new programmes and resolved four existing null advertiser IDs without duplication. Independent query confirmed 26 programmes, 26 unique IDs, 26 owner publication approvals and 26 accepted memberships. New source discovery and exact item evidence remain pending; no application deployment. Candidate CI passed at b3b007e8602f710db8f34f7dae0da25f6b49ec9a (run 46500688209). Continue PR #366.

## 30 November 2026 | Owner-confirmed 26-programme expansion (v0.5.7 candidate)

Owner confirms all 26 programmes in advertiser-directory (2).csv accepted for integration and authorised supplier assets within programme terms. Five new: WorldSIM 104675 (directory feed no), Lush Lobster 130141 (yes), Willow Parking 121428 (yes), Rit Concept 131305 (yes), brickzonehub 121692 (no). Resolved Simply MOT 126889, Broadband Genie 12213, BroadbandCoop/MobileCoop 30943, Your Co-op Energy 86971. Public registry, editorial studios, taxonomy and owner register expanded; source-level rights, current stock, exact GBP, authentic tracking URLs and promotion eligibility still require evidence. Directory URLs are official referrals only, not invented affiliate links. Native tyre synthetic acceptance passed CI 46496184180 job 142121592993; production SQL latency and migration remain outstanding. No new DB grants, schedules or production build. Continue existing PR #366 only.

# AVUQO 0.5.7 consolidated checkpoint

Started from main d798314356f01cc20f64e5a9d45d78ec69fe07bd; production 0.5.6 remains 5ed419e1f43c2626ce7243c4431887bf8b53dafa. This is not an acceptance or release claim.

| Requirement | Candidate state / remaining evidence |
| --- | --- |
| 1 Tyre latency | Actual EXPLAIN ANALYZE: old exact 205/55 R16 name query 15,261ms, 49 rows, 24,474 filtered, 768,941 shared hits and 14,970 reads; digest was join filter not index condition. Scalar digest rewrite 234ms and index condition, 49 rows. Brand scalar 6,689ms; JSON projection 1,165ms; guarded size facets 4,953ms; guarded price-low 6,119ms. Cache and load vary. Candidate migration preserves all gates and grants; synthetic PostgreSQL test staged. Need parity, repeated measurements and live execution before release. |
| 2 Pneus | Existing exact identity and private adapter preserved; source GBP evidence not established. Aggregate DB inspection did not complete; do not infer currency or public eligibility. |
| 3 Eligible stock | Existing ordinary admission path retained; no inventory expansion yet verified. |
| 4 Sitemap | Add index and retailer shards (max 4 ordinary shopping pages each), deduplicate canonical slugs and stop on unavailable reads. No new public URL count claimed before live acceptance. |
| 5 Affiliate | Dormant internal audit of static merchant destinations; validate original publisher/advertiser for embedded destinations, no tracking clicks or redirects, explicit 404/410 only, classify unresolved separately. Exact product source destinations and schedule still need audit and acceptance. |
| 6 Website prices | Existing feed reconciliation and promotion registry retained; exact website price and campaign SKU evidence outstanding. |
| 7 Usability | 0.5.6 acceptance preserved; full mobile and dynamic page acceptance outstanding. |
| 8 Specs | Repository master delivery plan and feature tracker retained; original Master Product Build Specification and supplements require full crosswalk. |
| 9 Records | Candidate updates across master handovers, machine state, changelog and Control Centre. No production app build or DB migration in this checkpoint. |

Native fixture tests exact size, manufacturer, price ordering, stale digest, rights, invalid dimension, conflict, emergency stop and service-only ACL. Do not loosen source rights, freshness, currency, affiliate or fitment constraints. Continue same candidate branch, then run full CI and release once.

Local validation: CI-placeholder Next production build exit 0; project register passed; full unit suite 831/844, the same 13 legacy Awin, eBay and Petlibro failures as 0.5.6. All eight new unit cases passed. Native PostgreSQL execution remains pending (local psql unavailable); do not call this migration accepted. No production deployment initiated.


## 1 December 2026 | Pneus native acceptance and release preflight

Tested commit 756335ffff26fc9eb8ef26acbc92d8b8acef97b4: quality run 46751969528 and secrets run 46751969480 passed, including native PostgreSQL and two-session concurrency. Read-only live check: 49 snapshot jobs, zero binding mismatches, max 20,016 rows, one pending job, all required service-role grants present and one owner. Distinct digest recovery additionally validates journal normalization version before archive download, bounded cron diagnostic, read-only preflight query and regression contract.

Update all relevant permanent records and Development Register alongside implementation; consolidate related improvements on PR 366, release as a tested batch only. No production writes in this increment.

Verify new CI; resolve pending job safely, review compact shadow digest-only retention compatibility and supplier replay before coordinated migration/deploy. No retention deletion or public release authorised.


## 2 December 2026 | Terminal private import reconciliation

Candidate claim RPC now atomically reconciles already finished exact Pneus private imports with an expired/no active lease, validated source binding, matching record counts and review/excluded totals. Ordinary claim ceiling and source controls preserved; terminal-only repair can recover exhausted attempts without reopening imports. Worker returns terminal outcome without reappend or download and resumes by committed row count rather than rounded chunk capacity. Native acceptance and live read-only reconciliation preflight still required. No production mutation or deployment. PR 366 consolidated batch.


## 2 December 2026 | Native terminal reconciliation acceptance

Added isolated PostgreSQL fixture exercising the actual candidate claim RPC with expired and active leases, exhausted retries, emergency stop, invalid row parity, terminal journal recovery, repeat rejection and role grants. Hardened null handling for request and checkpoint validation. Fixture is wired into native CI, not yet executed or accepted. No live mutation or deployment; batch PR 366 only. Real pending job preflight and wider retailer coverage remain outstanding.


## 2 December 2026 | Retailer refresh expansion and native CI correction

Quality run 46952607618 failed native PostgreSQL parsing of versioned archive migration line 64; build, lint, deployment safety and compact recovery passed. Parenthesised CASE expressions in both versioned archive and terminal claim candidates. Expanded existing general private Awin daily rotation from four to all ten exact approved feed pairs, including Cadbury, Craft Buddy and additional Petlibro feeds; existing membership, format, source and rights gates retained. No new supplier permissions, no automatic publication, no claim of new live products. New CI required. No new branch; existing PR 366 candidate retained until release acceptance.


## 2 December 2026 | Retailer portfolio freshness and automatic control

Corrected active portfolio scheduler to use newest exact feed observation before format/size eligibility. Stale compatible observations no longer mask newer incompatible/oversized feeds. Automatic rotation now obeys AWIN_AUTO_IMPORT_ENABLED before invoking manual stage. Existing permissions retained; no new public product count claimed. Existing release line only, production unchanged, CI required.


## 2 December 2026 | General retailer eligible row discovery throughput

Expanded bounded oldest-first private live recheck discovery from 300 rows to at most 1,200 per feed invocation, reading before timestamp updates and deduplicating record IDs. Existing configurable 20/default, 50/max verification write budget, exact current feed digest, stock, GBP, affiliate link, rights and source-control checks remain unchanged. Intended to avoid starvation from ineligible rows at the front of a feed. No actual catalogue increase asserted until CI and live metrics verify it. Existing PR 366 release line; no production deployment. Next: category and navigation coverage and measured conversion throughput.


## 2 December 2026 | Bounded multi-cohort catalogue conversion

Existing minute conversion worker now processes up to three distinct cohorts per claimed run when the existing AWIN_CATALOGUE_SCALE_ENABLED opt-in is enabled (up to 150 selected rows versus 50). Default remains one cohort of 20. Rotates slots, deduplicates exact cohorts, stops on rejection and does not start new work after a 90-second budget. Existing atomic claim and canonical gates retained. Aggregated multi-feed counts are not attributed to a single retailer. No actual live growth or CI acceptance claimed; no production deployment. Existing release line only. Next: ordinary catalogue, category and navigation coverage.

## 2 December 2026 | Consolidated CI repair candidate

Quality run 46965191950: build, deployment safety and secret checks passed; native compact archive SQL failed on two malformed dollar delimiters, retailer rotation and live recheck tests expected superseded source shapes. Corrected both SQL function delimiters and aligned regression assertions with exact newest observation, 1–5,000 row eligibility, global automation gate and four 300-row bounded discovery windows. Existing rights and write limits retained. CI required; no live inventory growth, production migration or deployment claimed. Next: ordinary catalogue admission, category coverage and navigation on PR #366.

## 2 December 2026 | Retail classification and shopping navigation candidate

Expanded conservative retail classification with specific furniture, appliances, audio, photography, craft materials, pet accessories, sports and office product evidence; retained ambiguity review and existing rules. Retailer studios now expose department-filtered shopping links derived from independently admitted ordinary offers on the current page, and department shelves link to canonical product URLs. No source approvals, publication gates, inventory claims or database changes. CI and browser acceptance pending; wider feed conversion and ordinary admission remain open.

## 2 December 2026 | Programme discovery reconciliation candidate

Reconciled the owner-facing Awin discovery register with the 26-programme roster while preserving the original 16 historical observations. Ten additional identities are shown separately from source-registry membership confirmation; no source rights or feed publication permissions inferred. Updated reconciliation, dashboard labels and regression coverage. Prior classification batch fc4580b passed quality run 46967550660 and secrets run 46967550491. New CI pending; no live inventory or deployment claimed.

## 2 December 2026 | Exact fresh conversion candidate window

Quality run 46970626145 failed two stale 16-programme count assertions; security passed. Updated feed matrix and private import regression counts and owner matrix label. Canonical conversion now filters exact feed metadata and sorts fresh verification timestamps first before its bounded read, preventing older or other-feed rows from consuming the 100-row candidate window. Existing identity, rights, currency and publication gates unchanged. CI pending; no live inventory change or deployment claimed.

## 2 December 2026 | Expanded-roster feed boundary

Quality run 46971185807 failed a stale digest-only bridge assertion; security passed. Updated assertion to require exact digest, feed ID and authenticated verification. Hardened shared general feed parser for the expanded 26-programme roster: explicitly route newly recorded service advertisers and dedicated tyre suppliers away from ordinary physical-product classification, and reject mismatched supplied data_feed_id before private record creation. No new feed is approved or public stock claimed. This is a prerequisite for wider authenticated adapters, not completed retailer admission. CI pending.

## 2 December 2026 | Rit Concept bounded feed candidate

Added observed Rit Concept exact Google pair 131305:F5200 (4,995 listed on 2 Dec) to bounded private importer, Google schema projection, scheduled rotation and owner Run Now. Canonical bridge allows this exact pair only with explicit GBP evidence and positive product-specific classification; no default department for this retailer. Existing authenticated digest, stock, publisher and source gates retained. Rotation expanded to 11 positions. Lush Lobster F4553 (15,671 listed) remains large-feed candidate. SQL conversion queue and database-side import admission have not been expanded or verified; runtime preflight and CI pending, no public inventory growth claimed.

## 2 December 2026 | Expanded retail database and large-feed candidate

Added candidate database conversion queue migration for Rit Concept 131305:F5200 and Lush Lobster 130141:F4553, with distinct rotating slots and explicit existing evidence gates. Lush Lobster uses exact-pair bounded 20,000-row, 12MB compressed/64MB decompressed authenticated import, existing 250-row resumable RPC, full-file validation, 210-second write cutoff, and opt-in AWIN_LUSH_LARGE_FEED_ENABLED; other limits unchanged. Owner Run Now and rotation wired. Restored historical private tyre row normalization after CI regressions in general import and Pneus archive parity; ordinary canonical allowlist still excludes tyres. Candidate only, no runtime schema proof, migration application, deployment or live catalogue claim. CI pending.

## 3 December 2026 | Read-only retail acceptance diagnostics

Commit 1e80ce1 passed quality 46984476180 and security 46984475944. Fixed circular Lush Lobster acceptance gate: authenticated owner read-only preflight can now inspect the exact large feed while scheduled and manual writes remain opt-in. Added bounded preflight review/exclusion counts, explicit known-stock GBP tracking and image-presence evidence counts (not publication permissions), and resumable saved-row diagnostics. No production migration or deployment initiated; actual authenticated runtime results remain outstanding.


2026-12-04: Expanded retailer conversion queue installed in Supabase migration history as 20261204085529 (repository candidate 20261202223000). Both new exact feed pairs present; service-role-only ACL verified. Individual slots 6 and 7 returned PETLIBRO 77952:109051 (16 and 13 selected respectively); Rit Concept and Lush Lobster have zero staged records. Combined eight-slot query timed out. No new public inventory or production website promotion verified.


2026-12-04: Corrected preflight availability normalization (whitespace and hyphens, not literal backslash/s), and large Lush rotation diagnostic count bounds for parsed rows (20,000 only for exact Lush pair). No feed write or publication permissions changed. Authenticated acceptance remains outstanding.
