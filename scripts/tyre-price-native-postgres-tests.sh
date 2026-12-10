#!/usr/bin/env bash
set -Eeuo pipefail
[[ "$(id -un)" == postgres && "${PGHOST:-}" == /var/run/postgresql && "${PGDATABASE:-}" == avuqo_tyres_ci_synthetic ]] || exit 1
[[ -z "${PGHOSTADDR:-}" && -z "${DATABASE_URL:-}" && -z "${SUPABASE_DB_URL:-}" && -z "${PGSERVICE:-}" && -z "${PGSERVICEFILE:-}" ]] || exit 1
run_sql(){ psql -X -v ON_ERROR_STOP=1 -h /var/run/postgresql -U postgres -d avuqo_tyres_ci_synthetic -f "$1"; }
run_sql tests/fixtures/pneus-gbp-transaction-acceptance.sql
run_sql tests/fixtures/pneus-versioned-staging.sql
run_sql tests/fixtures/pneus-compact-legacy-write-guard.sql
run_sql tests/fixtures/pneus-versioned-archive-acceptance.sql
bash scripts/pneus-compact-native-concurrency.sh
run_sql tests/fixtures/pneus-terminal-reconciliation-acceptance.sql
bash scripts/pneus-versioned-native-concurrency.sh
run_sql tests/fixtures/tyre-price-local-schema.sql
run_sql supabase/migrations/20261117225500_verified_tyres_uk_shop.sql
run_sql supabase/migrations/20261129120000_tyres_uk_audited_price_reconciliation.sql
run_sql tests/fixtures/tyre-price-local-acceptance.sql
run_sql supabase/migrations/20261130192249_tyre_current_digest_read_plan.sql
run_sql tests/fixtures/tyre-current-digest-read-acceptance.sql
bash scripts/tyre-price-native-concurrency.sh
