# AVUQO live shopping audit and implementation checkpoint — 29 November 2026

## Executive assessment

AVUQO has a credible commerce foundation, a distinctive warm premium visual identity, 25 department destinations and 21 participating retailer/service studios. It is not yet a comprehensive comparison marketplace. The customer experience must lead with actual shoppable merchandise, then exact product research and independently evidenced comparisons. Existing data safeguards are an asset; do not bypass them to create apparent breadth.

Baseline independently observed on desktop in the browser: GitHub main `4a2b47e7d8f43feb7fbe6c91d6897b3ff2579914`, Vercel production `dpl_CxiUbMkt3XFW4DsQ2q4HbzV7D69T` READY with `www.avuqo.com` alias. PR #362 is deployed. Production tyre technical migration 20261129202350 is reported installed in the preceding handover; runtime technical coverage is not established here. Read-only database observation latest source receipt at 20:37:16 UTC; independent acceptance of enriched fields remains outstanding.

## Desktop observation log

All paths refer to https://www.avuqo.com. These observations are browser-visible; no staging counts are used as public coverage. The test session was already signed in as owner, so owner-only links are not evidence of their visibility to ordinary visitors. Mobile/tablet, signed-out acceptance, screen-reader and measured Core Web Vitals remain separate test work.

| URL | Observed outcome | Impact / priority |
|---|---|---|
| `/` | Seasonal Black Friday hero, two navigation rows, dated retailer promotions, department links, independent disclosure. Initial skeleton persisted before recovery. The sampled twelve verified featured items were all Tooled Up tools; six similarly named Starrett hole saws appeared in the selection. | P1: reduce duplication, diversify shelves using admitted inventory, lead with Shop. |
| `/shop` | 36 source-eligible offers rendered on page 1; 131 candidate pages displayed, not 4,716 verified products. Six retailer filter options, search, category/sort and next page. Feed categories include duplicates such as Garden & outdoors/garden outdoors and Tools & DIY/diy building. | P1: unified normalized consumer categories, relevant facet counts, pagination based on actual eligible results. |
| `/products` | Eight real-model editorial guides (including iPhone, MacBook, TV), plus approved canonical offer cards dominated by Tooled Up, before department links. Repeated generic absence-of-description copy. | P1: distinguish guides, products and shopping; make exact variant differences visible. |
| `/catalogue`, `/categories` | 25 department destinations; category directory reports 158 curated browse topics. Editorial pages are not evidence of stock. | P1: prioritize populated subcategories and dynamic browse facets with honest empty states. |
| `/partners` | 21 distinct participating partners with search and type/department filters, including Cadbury, Craft Buddy, Mozillion, Petlibro, PlayPress, Tooled Up, Tyres UK and Pneus. | P1: show clear live-range status and count; link directly to shopping shelves and keep advertiser-only providers separate. |
| `/categories/tech/products` | Five research guides; misleading independent 'No verified listings yet' panel followed by live Mozillion handset listings including iPhone 17 256GB Mist Blue at £890 and Galaxy S25 128GB Good as New at £450. | P1: put ordinary offers first; distinguish canonical comparison preview from available retail items. |
| `/categories/home/products` | Research guides for Ninja, Dyson, LEGO; empty canonical comparison panel followed by Tooled Up vacuums, snow shovels and other goods; repeated titles. | P1: fix merchandising and product taxonomy; distinguish variants. |
| `/categories/pets/products` | Dated Petlibro promotion plus ordinary feeder/fountain cards after incorrect empty comparison panel. | P1: prioritize current products, group variants and add pet-specific facets. |
| `/categories/toys-games/products` | PlayPress playset shelf, dinosaur playset and others, after contradictory empty panel. | P1: shopping-first layout, age and price facets. |
| `/categories/crafts/products` | Craft Buddy crystal-art kits/tool cards after contradictory empty panel. | P1: actual live evidence is not zero; do not claim all staged imports are released. |
| `/categories/gifts/products` | Cadbury chocolate bar variants and gift boxes, plus four participating retailers, after contradictory empty panel. | P1: useful weight, occasion, personalization and delivery facets. |
| `/products/makita-13mm-x-533mm-abrasive-sanding-belt-ea8337ee543066e9350a` | One Tooled Up offer, explicit warning not market-cheapest. General recommendations include unrelated hole saws and drills. | P1: exact variant/specification/description enrichment and relevant substitute recommendations. |
| `/products/apple-iphone-17` | Manufacturer guide with no verified price/affiliate link; separate ordinary iPhone variants exist in tech shelf. | P1: identity-safe crosslink to matching variants; do not claim equivalence from model family alone. |
| `/tyres/shop` | HTTP 200 but live inventory and current price check unavailable. Existing size inputs and technical finder/compare links. No SKU prices rendered. | P0: restore reliable eligible read path; keep fail-closed behavior. |
| `/groceries` | Nine supermarket choices, quick-add and free text; each showed incomplete/no data at empty-list baseline. Personal manually-entered pack costs supported; no complete live comparison. | P1: licensed exact product/pack and unit-price coverage. |
| `/marketplace/compare` | Hub separates product, grocery, tyres, contracts, travel and financial comparison. Not itself a price table. | P1: clearly label calculators vs actual comparisons. |
| `/sales` | Editorial seasonal guidance and promotional sections, no claim of comprehensive live sales. | P1: prominently distinguish active promotions, ordinary retail and evidence-backed reductions. |
| `/shopping` | Editorial landing and retailer/department journeys. | P1: make it easy to reach a single main shopping shelf rather than navigating multiple near-duplicate hubs. |
| `/wishlist`, `/watches` | Saved collection routes exist; Watches explicitly say no automated checks, email or push alerts. | P2: implement opt-in alerts only on fresh exact matches; preserve account controls. |

## Real shopping journey checkpoint

| Need | Outcome observed | Remaining proof |
|---|---|---|
| Phone | Partial: exact condition, colour, storage and real Mozillion prices in tech shelf; guide not connected to specific variant. | Filter, offer detail and destination/context validation. |
| Television / laptop | Partial research: LG and MacBook guides; no current eligible offer displayed on the guide. | Rights-cleared live seller coverage and exact matching. |
| DIY | Partial shopping: Makita belt, drills and tools with prices; one-seller detail. | Full comparison and outbound validation. |
| Home / garden | Partial: tool-heavy home shelf and repeated titles, not broad general furniture/appliances. | Garden shelf, retailer diversity, category facets. |
| Pets | Partial: Petlibro current offers and separate announced sale. | Compare feeder variants and delivery. |
| Toys / craft | Partial: actual PlayPress and Craft Buddy shelves. | Age/material/brand filters, outbound links, return context. |
| Chocolate/gifts | Partial: Cadbury item cards. | Occasion/weight facets, retailer destination. |
| Tyres | Failed on current price read. | Restore exact-size inventory, brands, load/speed/season evidence; separately verify fitting and delivery. |
| Grocery | Partial list building; no live basket comparison established. | Exact licensed item/pack matching and known missing prices. |

No purchase, account mutation or checkout was performed. Search suggestions currently expose a small static list in shared header source, not proven product suggestions. Remaining tests: typo/synonym behavior, search/filter submission, paginator traversal, retailer deep links, back-state, anonymous access, 404, keyboard, tablet/mobile, performance and full competitor journeys.

## Competitor benchmark (provisional directional rubric)

Scores from 0 (absent) to 10 (strong mature capability), only where direct present-day feature evidence is sufficient. `—` means untested, not zero. Do not treat this as a final competitor usability survey.

| Platform | Ordinary catalogue | Exact comparison | Price history / alerts | Specialist journey | Evidence / lessons |
|---|---:|---:|---:|---:|---|
| AVUQO | 4 | 2 | 1 | 2 | Actual multi-retailer shelves, generally single seller, alerts explicitly inactive, tyre outage and grocery gap. |
| idealo | — | 8 | 9 | — | Public [FAQ](https://www.idealo.co.uk/magazine/faqs) documents price history and target-price notifications. |
| PriceSpy | — | 8 | — | — | [Comparison policy](https://pricespy.co.uk/information/how-we-compare-prices) describes both paying/non-paying stores and price ordering. |
| Trolley | — | 8 | 8 | 8 | [Supermarket comparisons](https://www.trolley.co.uk/help-guide/how-do-i-compare-supermarket-prices/3662), [history](https://www.trolley.co.uk/help-guide/how-do-i-see-price-history/3674), [alerts](https://www.trolley.co.uk/help-guide/how-do-i-setup-price-alerts/3672). |
| Tyre Shopper | — | — | — | 8 | [FAQ](https://www.tyre-shopper.co.uk/faqs/index) separates fitted inclusion and disposal fee. |
| Amazon UK, Google Shopping, Argos, Currys, John Lewis, eBay UK, PriceRunner, HotUKDeals, MoneySuperMarket, Blackcircles | — | — | — | — | Benchmark directly on equivalent journeys before scoring. Study marketplace aggregation and condition, category-specific filtering, delivery/collection, technical product tables, promotion discussion, quote journeys and fitted prices respectively. |

## Production diagnostics and release constraints

Supabase logs independently recorded repeated statement timeouts at 20:32 UTC. Existing tyre digest index is installed; historical `pg_stat_statements` shows shop reader max ~7.8s and size facets max ~7.6s, close to the documented API timeout. The price, size and manufacturer RPCs use parallel expensive data reads. This indicates a performance boundary, not proof that the recent enrichment caused it. Do not raise timeouts blindly or cache beyond source freshness. Next: isolate timings/plan for exact current digest and each RPC, compare under realistic load, improve shared eligible-query/index strategy, regression-test price/size/brand and emergency stop invariants, then validate browser. Vercel logs contemporaneously showed `/about`, `/privacy`, `/terms`, `/cookies`, `/affiliate-disclosure` unstable `Date.now()` during prerender; verify actual legal routes and locate the cause before editing.

Pneus remains private until authenticated GBP and exact variant evidence pass. Tyres UK price means unit price only, not delivered or fitted quote or certified fitment. No production supplier gates, permissions, schedules or data changed in this shopping presentation batch.

## Consolidated backlog and acceptance gates

| Batch | Priority | Reuse / implementation | Measurable acceptance |
|---|---|---|---|
| A — Shopping clarity | P1 | Existing category showroom reader, ordinary retail shelf, comparison preview and ribbon; move shopping earlier; correct false empty-state wording; keep original guides. | Public Shop goes to live shelf, six sampled departments show ordinary products above research, empty/unavailable states distinguish evidence, no permissions or product admission changes. |
| B — Critical reliability | P0 | Current tyre RPC/index/worker, site content components, runtime logs and existing CI. | Unfiltered, page 2, exact 205/55 R16 and manufacturer filter complete within agreed API budget; no stale/unsupported offers; legal routes return correct managed/default content without runtime errors. |
| C — Catalogue engine | P1 | AUTO-CAT-01..06, existing review and conversion workers, canonical taxonomy, exact merchant evidence and owner overrides. | Count distinct actually rendered/admitted canonical products and retailer offers separately; no default category duplicates; meaningful facets; reject mismatched SKU/digest/image/currency and expired offers. |
| D — Search + decision pages | P1/2 | Current search, product/offer pages, metadata, image gallery, save/watch/basket. | Exact model/condition/storage matches, typo and synonym fixtures, accessible suggestions, meaningful brand and rating facets, price and delivery provenance, relevant alternatives, URL-restorable filters and back navigation. |
| E — Specialist comparison | P1/2 | Existing groceries, tyre compare and variant finder, approved supplier and source controls. | No complete grocery total unless every matched pack has current data; distinguish user prices and loyalty terms; tyre unit/delivered/fitted separately; no fitment assertion from candidate. |
| F — Trust, retention and automation | P2/3 | Existing Control Centre, watches, first-party analytics, campaign/promotions, owner pause and evidence withdrawals. | Opt-in alerts only from fresh exact offers, independent rankings, no fabricated reviews/savings; measure public search success, current-offer coverage, freshness and genuine click-through; no duplicate workers/database or unnecessary paid services. |

Visual direction: retain warm ivory, navy/violet, subtle borders and seasonal artwork; one obvious search and Shop entry, responsive compact filters, real-photo product cards with variant, retailer, item price, stock and delivery status; research and promotion modules below actual product results. Reduce repetitive disclaimers to contextual one-line labels plus expandable evidence detail. Test 360/390/768/1024/1366 widths, touch targets and keyboard focus, contrast and layout overflow. Full benchmark, accessibility, signed-out and mobile/tablet audit still open.

## Implementation handover

Candidate Batch A changes use existing data reads: category hero links directly to the filtered retail shelf; approved ordinary cards precede research/compare cards; comparison empty state cannot claim that current ordinary listings do not exist; availability outages are distinguished; ribbon Shop links to `/shop`. No evidence gate changed. Regression cases cover ordinary vs comparison, absence vs unavailable. Local targeted tests passed (21/21) and TypeScript check passed; full CI, deployment and live post-change verification are pending. Record exact commit, CI and deployment once available. Preserve all AUTO-CAT requirements and historical evidence; continue Batch B reliability before claiming public tyre acceptance, then C–F. Group application, regression and register changes in one coherent release; do not create redundant builds or replay the applied tyre migration.

### Security and broad regression checkpoint

The initial local production build finished compilation and static generation but failed the Next.js dependency security gate. Repository-pinned Next.js and eslint-config-next were updated together from 16.4.2 to compatible 16.4.6, with the lockfile. The package audit reported zero production dependency vulnerabilities after the update (before: one affected dependency). See the [maintainer advisory index](https://github.com/vercel/next.js/security/advisories). The fresh production build passed with CI's non-production configuration. Version 0.5.4 is the consolidated candidate. Do not infer that this proves the entire application is secure; production acceptance still pending.

Broad local Node suite on baseline: 808/821 passed; candidate before dependency patch: 809/822 passed, with the same 13 failures. These are not hidden or treated as green: seven legacy Awin private/probe/adapter test files fail, two eBay notification assertions fail, and four older Petlibro normalizer assertions fail. Preserve these as separate regression debt; compare any future result against the exact baseline. Local targeted lint returned no errors (two pre-existing supplier-image optimization warnings).
