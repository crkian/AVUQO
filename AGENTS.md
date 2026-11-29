## 29 November 2026 | Catalogue scale migration history and worker diagnostics

29 November 2026 | CI 46276152605 passed and Vercel deployment f145291 succeeded. Production scale migration 20261125171948 recovered verbatim from Supabase history (16,545 characters, recorded MD5 d44fd41afa0c77387754a37f68700c15); added versioned historical SQL, not replayed. Subsequent Tooled Up draft admission remains separate. Live limits 50 conversion and 60 shopping review; prior 24h journal: 19,033 canonical acceptance events across 395 successful conversion runs, 277 no-current-row runs, 8 HTTP 503 failures; 964 portfolio acceptance events. Not unique products or public inventory. Candidate regression tests cover scale and worker now distinguishes queue and staging errors. CI/deployment pending; verify public inventory, Pneus explicit currency and broader retailer admission.

## 29 November 2026 | Tyre showroom regression and Pneus matching candidate

29 November 2026 | Navigation release ffc5f5b deployed successfully; CI 46275789923 build/native acceptance passed, tyre showroom regression failed because the original educational size form was replaced. Candidate restores educational default and adds separate exact-size shopping submit action, with regression checks for both and bounded pagination. Private Pneus matching now independently compares title dimensions against Tyres UK candidate dimensions, separates agreement/conflict/unavailable, and retains zero verified equivalent offers. Explicit GBP remains outstanding; no new publication. Candidate tests and deployment pending.

## 29 November 2026 | Tyre runtime acceptance and shopping navigation candidate

29 November 2026 | First post-install tyre cron at 14:52 UTC HTTP 200: 3,782 verification events, 3,624 distinct audited changed SKUs (2,408 increases, 1,216 decreases); 5,453 ever verified and 4,558 latest digest matches of 28,990 private staged SKUs. Not public inventory. Candidate customer journey changes: exact size shopping links, separate technical comparison and ordinary tyre browsing, raw bounded page lookahead before presentation filtering, retailer shopping crosslinks and updated truthful tyre copy. No supplier gates changed; CI and deployment pending.

## 29 November 2026 | Production tyre reconciliation installation

29 November 2026 | Production Tyres UK audited price reconciliation installed at 14:48 UTC. Repository migration 20261129120000_tyres_uk_audited_price_reconciliation.sql registered by Supabase as 20261129144815; do not reapply. Exact old function body matched 20261117225500_verified_tyres_uk_shop.sql before installation; exact new body verified after installation. Native PostgreSQL concurrency and acceptance passed on 7bd97152, workflow 46271223032 job 141372357312; build and lint passed. Audit ledger RLS enabled; anon/authenticated cannot execute or read, service_role can execute and read but cannot directly insert. Private evidence: 28,990 distinct staged GBP SKUs, 1,961 ever verified, 934 latest digest matches; eight pre-install cron runs HTTP 200. No post-install worker result yet; zero audited changes at observation. No new public inventory or deployment claimed. Preserve prior evidence. Next: verify genuine post-install worker and price-change audit, reconcile migration history without replay, complete Pneus currency/identity and wider eligible retailer shopping/navigation.

## 29 November 2026 | Tyre concurrency acceptance

29 November 2026 | Native tyre acceptance passed on commit 529d9009, workflow 46267949117 job 141362073657, including actual synthetic migration execution; Vercel success. Production read-only evidence: 28,990 staged GBP rows and distinct SKUs, 1,961 ever reverified, 791 latest digest matches; not public inventory. Existing production function retrieved and matches historical behaviour; automated exact body parity check not completed. Added executable independent two-session advisory-lock timeout and post-commit idempotence witness to existing local-only runner. New concurrency test execution pending; production migration not installed. Next: verify new CI step, exact live parity, then controlled installation and retailer expansion. No production DB writes or new branches.

## 29 November 2026 | Tyre native database acceptance candidate

29 November 2026: executable synthetic local PostgreSQL tyre price acceptance added to existing native CI job, using separate disposable database and actual versioned migrations. Covers increase/decrease, unchanged replay, ambiguous and duplicate identities, title/currency/stock/precision rejection, stale and older receipts, emergency stop, programme approval and RLS/grants. CI execution, two-session concurrency, production schema equivalence and installation pending. No live DB writes, no additional public inventory claimed. Next verify actual CI, then reviewed installation and wider retailer expansion.

## 29 November 2026 | Standing owner development continuity and build efficiency

Standing owner instruction (29 November 2026): future chats must read current main AGENTS.md, AVUQO_START_HERE.md, active master MD+JSON and feature tracker MD+JSON before substantive development. Use substantial coherent batches, main only, one atomic multi-file commit where possible; avoid file-by-file pushes, redundant builds and documentation-only deployments. Keep the owner backend Development & Intelligence Register, master handovers, project status, changelog and feature trackers current within each substantive release. Preserve original requirements and historical evidence. Record exact tested/deployed SHA, actual runtime evidence, blockers and next executable tasks; label candidates separately from live. Do not invent successful tests or public inventory. Recheck live evidence when material; avoid repeated audits that do not advance delivery. No unnecessary infrastructure spending. Do not weaken merchant rights, privacy, source freshness, authentication or fitment gates.

29 November 13:19 UTC read-only Supabase evidence: latest five Tyres UK scheduled runs 12:07, 12:22, 12:37, 12:52, 13:07 all HTTP 200 with 137, 140, 159, 144, 158 verified rows respectively (738 events, not unique products). Audit table absent; price reconciliation candidate not installed. Existing function MD5 45a17a4a38b2e6bf3ca2bf57137cb2d5; anon/authenticated execute denied. Vercel combined status success for 6100aab970dc83362759161bed999288b32c3292; full CI and exact public HTTP acceptance not confirmed.

Next substantive batch: executable isolated PostgreSQL acceptance of audited price reconciliation (including concurrency, duplicates, stale receipts and permissions), then reviewed migration installation, Pneus currency evidence and wider eligible retailer coverage. No production DB writes or new branches in this policy checkpoint.

**17 November 2026: READ THE CURRENT MASTER HANDOVER FIRST:** [`docs/AVUQO_ACTIVE_HANDOVER.md`](docs/AVUQO_ACTIVE_HANDOVER.md), especially its top *MASTER READ THIS FIRST* chapter, then the JSON companion. It supersedes the dated 16-Nov snapshots below. One platform includes existing premium design, major backend/Control Centre, networked affiliate comparison/deals, optional authorised future checkout/dropshipping, marketing, accounts and eBay privacy release. Every substantive PR must update the master MD+JSON, status, changelog and feature tracker MD+JSON. eBay production remains NO-GO pending four-foundation exact reconciliation and nine-only additive release.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Required full current Git handover (16 November 2026)

**Also read and update** [the full source/branch feature tracker](docs/AVUQO_GIT_BRANCH_SOURCE_FEATURE_TRACKER_2026-11-16.md) + [JSON](docs/AVUQO_GIT_BRANCH_SOURCE_FEATURE_TRACKER_2026-11-16.json) and [Awin finishing board](docs/AVUQO_AWIN_COMPLETION_BOARD_2026-11-16.md) on every substantive task. The tracker inventories 25 refs and 37 owner-source features as of 16 Nov. Historic C:\\avuqo installers and the development-reset SQL are NEVER live deployment instructions.

**START with [docs/AVUQO_ACTIVE_HANDOVER.md](docs/AVUQO_ACTIVE_HANDOVER.md) and [docs/AVUQO_ACTIVE_HANDOVER.json](docs/AVUQO_ACTIVE_HANDOVER.json)** in current `main`. Both include the source-of-truth 13 scheduled jobs, current private vs public product status, six merchant permission reviews, 7 open PRs, 22 priority open tasks and links to the original 9 owner sources, 29 roadmap workstreams and 12 gaps. Older 14 Nov handovers and branch inventories remain valuable historical snapshots, never current counters.

**Every implementation PR must commit the handover, not leave it in a chat:** Update BOTH active Markdown + JSON plus `docs/PROJECT_STATUS.md` + `CHANGELOG.md` with every completed change, verified tests/branch/merged SHA and deployment, outstanding work, new owner instructions, rights/safety/production implications and next execution. GitHub CI `scripts/check-project-register.mjs` enforces all four files in feature/scheduler/schema PRs. After merge recheck exact deployed app SHA: `vercel.json.ignoreCommand` can intentionally skip docs-only builds. Do not copy private original specs/screenshots, customer records, credentials or unlicensed media into public Git.



## Complete project and owner idea registry (14 November 2026)

The durable [master Git/branch/idea index](docs/AVUQO_COMPLETE_GIT_BRANCH_IDEA_HANDOVER_INDEX_2026-11-14.md) and [machine-readable companion](docs/AVUQO_COMPLETE_GIT_BRANCH_IDEA_HANDOVER_INDEX_2026-11-14.json) map **all 22 GitHub branch names observed on 14 Nov**, 5 draft PRs, 29 roadmap workstreams, 12 known requirement gaps, 9 original owner source assets, and the handover hierarchy. Read these when the owner asks for "everything", wants a comprehensive delivery plan, or starts a new project workstream. Re-query GitHub for the *current* branches/PRs and Vercel for production before acting. Do not commit confidential source PDFs or unpublished design binaries into the public repo to make the index look complete. Never call mapped ideas "live" without implementation, data rights, production and actual acceptance evidence.

## Required restart protocol (13 November 2026)

**FIRST: fetch from current `main`** `AVUQO_START_HERE.md`, `docs/AVUQO_LIVE_HANDOVER.md` and `docs/AVUQO_CURRENT_STATE.json`; then the Compass, status, backlog and relevant implementation sources. This is the canonical quick handover and overrides stale pending wording from old PR plans.

**SECOND: verify reality** using connected GitHub and Vercel, not this file alone: current main HEAD, open PRs, latest READY production deployment SHA and `www.avuqo.com` alias. For Awin/eBay/tyres, verify live Supabase rights, freshness and source state separately. Clearly label code live, private showroom, provider-approved, public offer live and blocked. Never assume an API approval from earlier conversation.

**THIRD: after each release**, update readable handover, machine-readable JSON, Compass (if strategy changed), status and changelog. When exact deployed SHA is known only after merge, a follow-up docs-only release record is needed, and every future chat still must recheck Vercel. Protect latest Awin/eBay/tyre/auth/Control Centre work; selectively port old design components onto current main only. Public customer features belong on production routes, not permanent `/preview` pages.

## Private streamed React Server Component access (14 November 2026)

The Control Centre layout's login redirect alone does **not** guarantee that a child Server Component cannot be evaluated and serialized during concurrent Suspense streaming. For every owner/admin-only route that makes private database queries, **await the verified role check in the data-owning page/server component before DB client creation, querying or JSX**, and ensure nested independently async data components also guard their own reads when practical. Do not use client-only controls or a rendering fallback as authorization. PR #197 triggered an unauthenticated RSC UI serialization finding and the `fix/live-data-auth-before-private-stream-20261114` hotfix addresses Live Data specifically; broader page reviews require separate evidence. Signed-out smoke of actual response bytes is required for acceptance.

## Branch discipline and cleanup (14 November 2026)

- Always branch from currently verified `main`, one small PR per release. Do not leave idle merged branches, push directly to production or use a stale historical branch as the new baseline.
- `.github/workflows/verified-merged-branch-cleanup.yml` runs after main pushes and removes **only** unique verified merged PR #127+ branch tips matching the frozen final reviewed commit, with no active PR, protection, security or original design archive. It cannot safely retire branches whose history has diverged.
- Historical refs and all open PRs require diff-to-current-main reconciliation before closure. The 14 Nov branch inventory was reduced from 63 to 25 by merged-PR cleanup and then to **22 including main** after separately verified closed-PR #50/#51/#85 reconciliation; current names and proof live at `docs/BRANCH_REDUCTION_RESULTS_AND_RECONCILIATION_2026-11-14.md`. Do not delete other divergent refs without source-by-source reconciliation. Preserve original visual assets, security evidence and risky Tyres UK prototypes until value is incorporated or explicitly rejected with documentation.
- After an actual production release, record the exact GitHub SHA, Vercel READY ID, aliases and acceptance evidence in START_HERE, live handover and machine state, and verify the automatic cleanup's updated branch inventory before claiming the branch was removed.

## AVUQO living project context (read before doing work)

- Read `docs/PROJECT_STATUS.md`, `docs/ROADMAP.md`, `docs/SOURCE_TO_CODE_AUDIT_2026-11-02.md`, `docs/SOURCE_MANIFEST_2026-11-02.md`, `docs/SOURCE_REQUIREMENT_GAPS_2026-11-02.md`, `CHANGELOG.md` and `package.json` from the **current** GitHub branch. Current `main` and verified production data override dated snapshots.
- Check open PRs and branch ancestry before modifying `main`; never overwrite another branch's unique work.
- Update `docs/PROJECT_STATUS.md` and `CHANGELOG.md` whenever a feature's status or release scope changes. Bump `package.json` and the lockfile together when creating a software release. Do not invent a deployed commit, version or live capability.
- Distinguish draft, merged, and production-verified states. A successful preview is not a public release. Staged Awin products and future affiliates are not automatically licensed for public offer publication.
- No raw API credentials or private user/customer data in Git. Keep marketing, source activation and outbound email disabled until verified and approved.

## Permanent warm-premium visual and cross-chat handover (10 November 2026)

- **Always read `docs/AVUQO_PROJECT_COMPASS.md` first**, then the dated project status, live `main` and release evidence. The Compass indexes all original uploaded PDF/markdown specifications, user screenshot mockups, branch audit, source rights, seasonal plan, self-advertising and automation decisions.
- Read `docs/design/AVUQO_WARM_PREMIUM_VISUAL_IDENTITY_2026-11-05.md`, `docs/design/avuqo-warm-tokens.v1.json`, `docs/design/AVUQO_PAGE_BLUEPRINTS_AND_DESIGN_COVERAGE_2026-11-05.md` and `docs/design/AVUQO_VISUAL_REFERENCE_INDEX_2026-11-10.md` before changing any customer-facing design.
- **Do not drift away from the approved look:** warm ivory/cream pages, navy text, violet/indigo controls, high-quality category photography, inviting seasonal heroes, carefully spaced cards, My AVUQO personal tools. Tyres can have a dark-plum specialist theme but must share the brand.
- The old `design/warm-premium-visual-system-20261105` and `feature/warm-premium-experience-v1-20261105` branches hold original assets and unmerged UI. They are divergent from production; **selectively port**, never wholesale merge.
- Original screenshots contain illustrative AVUQO Scores, product prices, drops, reviews, budgets and advertiser logos. These are **not verified production data** and must never be silently treated as valid offers or customer metrics.
- Reuse existing `/control-centre/site-advertising`, `/control-centre/marketing`, `/control-centre/seasonal` and `/control-centre/source-atlas`. Independent editorial content, paid campaigns, social promotion and affiliate links have different approval gates. Respect kill switches.
- In every new coding session, fetch this file and the Compass from current GitHub. This handover is durable documentation, **not automatic conversational memory**. Update both project status and Compass after verified releases and clearly identify any work still in a branch.
