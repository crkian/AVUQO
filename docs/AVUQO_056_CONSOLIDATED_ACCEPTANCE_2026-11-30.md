# AVUQO 0.5.6 consolidated release

PR #365 head 4eee044f771fb9fbc47f63910b0e732e78c9cc2d plus local checkpoint f0e1c2b1c28c63188c02b0b6d29d61c0dbbb9cb7, both based on 0.5.5 main 8c9efa76b07c68da531bb07d387c238d25a19899. Preserve the PR's sitemap/redirect/robots changes and prior measured inventory evidence; use one tyre reader and one filter rendering implementation.

- Normal tyre form and price results independent; optional size/manufacturer suggestions via explicit link. The existing 5s/8s request bounds, exact brand and dimension filters, product-derived suggestions and fail-closed validation are retained.
- Managed legal/editorial content explicitly awaits Next request context before entering optional-content fallback handling. Verify About and legal pages after release; the exact internal clock source is not independently proven.
- The PR recorded 593 size combinations and 24,322 supplier listings at 11:22 UTC, including 491 for 205/55 R16. These are supplier snapshot counts, not current public inventory. Later read-only query statistics show a shop RPC maximum of ~8s and size facets ~7.6s. No SQL optimisation or sustained latency claim.
- Baseline 0.5.5 live categories/search journey checked; all 25 links present. Preserve permissions, freshness and merchant rights. No database schema, publication or cron changes.

Combined local validation: production build exit 0; 60 targeted regression tests and 7 SEO tests passed, register check passed. Full suite 823/836, identical 13 legacy failures to untouched main 821/834 (Awin probe/adapter, eBay notification and Petlibro normalizer tests). Reconciled obsolete robots sitemap expectation against the actual permanent redirect and explicit XML endpoint. CI and live acceptance pending.

Remaining: full sharded sitemap, sustained tyre performance, broader mobile/anonymous route checks, Pneus, affiliate destination monitoring, price reconciliation, AUTO-CAT and supplier operations.
