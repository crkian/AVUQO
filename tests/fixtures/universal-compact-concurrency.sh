#!/usr/bin/env bash
set -euo pipefail
# Only the disposable CI database, through the local Unix socket.
unset DATABASE_URL SUPABASE_DB_URL PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
export PGHOST=/var/run/postgresql PGDATABASE=avuqo_universal_ci_synthetic
sql(){ psql -X -v ON_ERROR_STOP=1 -qAt "$@"; }
[[ "$(sql -c 'select current_database()')" == avuqo_universal_ci_synthetic ]]
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
scope=awin:race:synthetic
digest="$(printf 'c%.0s' {1..64})"
sql -c "select avuqo_universal_compact_candidate.begin_snapshot('$scope','v1','$digest',repeat('e',64),1,'2026-01-01T00:00:00Z')"
cat > "$tmp/first.sql" <<SQL
begin;
select avuqo_universal_compact_candidate.append_chunk('$scope','v1','$digest',0,'[{"identity":{"sku":"one"},"content":{"title":"synthetic"},"observation":{"price":25},"receipt":{}}]');
\! touch "$tmp/locked"
select pg_sleep(3);
commit;
SQL
sql -f "$tmp/first.sql" > "$tmp/first.out" &
first=$!
for ((i=0;i<100;i++)); do
 [[ -f "$tmp/locked" ]] && break
 sleep .05
done
[[ -f "$tmp/locked" ]]
sql -c "select avuqo_universal_compact_candidate.append_chunk('$scope','v1','$digest',0,'[{\"identity\":{\"sku\":\"one\"},\"content\":{\"title\":\"synthetic\"},\"observation\":{\"price\":25},\"receipt\":{}}]')->>'reused'" > "$tmp/second.out"
wait "$first"
grep -qx true "$tmp/second.out"
[[ "$(sql -c "select committed_rows||':'||next_sequence from avuqo_universal_compact_candidate.snapshots where scope='$scope'")" == 1:1 ]]
[[ "$(sql -c "select count(*) from avuqo_universal_compact_candidate.members where scope='$scope'")" == 1 ]]
[[ "$(sql -c "select avuqo_universal_compact_candidate.seal_snapshot('$scope','v1','$digest')")" == 1 ]]
echo "Concurrent exact replay retained one durable membership"
