#!/usr/bin/env bash
set -euo pipefail
unset DATABASE_URL SUPABASE_DB_URL PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
export PGHOST=/var/run/postgresql PGDATABASE=avuqo_universal_ci_synthetic
target=avuqo_lean_restore_ci_synthetic
sql(){ psql -X -v ON_ERROR_STOP=1 -qAt "$@"; }
[[ "$(sql -c 'select current_database()')" == "$PGDATABASE" ]]
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
sql <<'SQL'
do $$
declare s bigint; b bigint; r jsonb;
begin
 insert into avuqo_lean_candidate.scopes(source_id,merchant,feed) values('backup-test','496','backup') returning id into s;
 b:=avuqo_lean_candidate.begin_snapshot(s,decode(repeat('c',64),'hex'),decode(repeat('d',64),'hex'),2,'2026-01-01T00:00:00Z');
 r:='{"id":"row-1","source_id":"backup-test","run_id":"run-1","source_record_id":"sku","raw_data":{"feed_id":"backup","catalogue_classification":null},"normalized_data":{"merchantExternalId":"496","description":"synthetic","raw":{"unknown":true}},"extra":42}';
 perform avuqo_lean_candidate.append_chunk(s,b,0,jsonb_build_array(r));
 perform avuqo_lean_candidate.append_chunk(s,b,1,jsonb_build_array(jsonb_set(r,'{id}','"row-2"')#-'{normalized_data,raw}'));
 if avuqo_lean_candidate.seal_snapshot(s,b)<>2 then raise exception 'backup seal failed'; end if;
end $$;
SQL
query="select s.id,s.scope_id,avuqo_lean_candidate.restore_page(s.scope_id,s.id,null,250)::text from avuqo_lean_candidate.snapshots s where s.sealed order by s.id"
sql -c "$query" > "$tmp/before"
[[ "$(wc -l < "$tmp/before")" -eq 2 ]]
pg_dump --format=custom --schema=avuqo_lean_candidate --file="$tmp/archive" "$PGDATABASE"
createdb "$target"
pg_restore --exit-on-error --dbname="$target" "$tmp/archive"
sql -d "$target" -c "$query" > "$tmp/after"
cmp "$tmp/before" "$tmp/after"
for table in scopes snapshots payloads members chunks; do
 [[ "$(sql -d "$target" -c "select count(*) from avuqo_lean_candidate.$table")" == "$(sql -c "select count(*) from avuqo_lean_candidate.$table")" ]]
done
[[ "$(sql -d "$target" -c "select count(*) from unnest(array['anon','authenticated','service_role']) r where has_schema_privilege(r,'avuqo_lean_candidate','USAGE') or has_function_privilege(r,'avuqo_lean_candidate.restore_page(bigint,bigint,text,integer)','EXECUTE')")" == 0 ]]
echo "Independent lean restore verified exact rows, manifest counts and restricted grants"
