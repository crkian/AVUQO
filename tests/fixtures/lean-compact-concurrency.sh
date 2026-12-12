#!/usr/bin/env bash
set -euo pipefail
unset DATABASE_URL SUPABASE_DB_URL PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
export PGHOST=/var/run/postgresql PGDATABASE=avuqo_universal_ci_synthetic
sql(){ psql -X -v ON_ERROR_STOP=1 -qAt "$@"; }
[[ "$(sql -c 'select current_database()')" == "$PGDATABASE" ]]
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
scope="$(sql -c "insert into avuqo_lean_candidate.scopes(source_id,merchant,feed) values('race-test','496','race') returning id")"
snapshot="$(sql -c "select avuqo_lean_candidate.begin_snapshot($scope,decode(repeat('6',64),'hex'),decode(repeat('7',64),'hex'),1,'2026-01-01T00:00:00Z')")"
[[ "$scope" =~ ^[0-9]+$ && "$snapshot" =~ ^[0-9]+$ ]]
row='[{"id":"race-row","source_id":"race-test","run_id":"run-1","source_record_id":"sku","raw_data":{"feed_id":"race"},"normalized_data":{"merchantExternalId":"496","description":"synthetic"}}]'
cat > "$tmp/first.sql" <<SQL
begin;
select avuqo_lean_candidate.append_chunk($scope,$snapshot,0,'$row');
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
sql -c "select avuqo_lean_candidate.append_chunk($scope,$snapshot,0,'$row')" > "$tmp/second.out"
wait "$first"
grep -qx t "$tmp/second.out"
[[ "$(sql -c "select count(*) from avuqo_lean_candidate.members where snapshot_id=$snapshot")" == 1 ]]
[[ "$(sql -c "select committed_rows||':'||next_sequence from avuqo_lean_candidate.snapshots where id=$snapshot")" == 1:1 ]]
[[ "$(sql -c "select avuqo_lean_candidate.seal_snapshot($scope,$snapshot)")" == 1 ]]
[[ "$(sql -c "select z->>'id' from avuqo_lean_candidate.restore_page($scope,$snapshot,null,1) z")" == race-row ]]
echo "Concurrent lean retry retained one complete membership"
