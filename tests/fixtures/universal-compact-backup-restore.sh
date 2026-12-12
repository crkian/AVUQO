#!/usr/bin/env bash
set -euo pipefail
unset DATABASE_URL SUPABASE_DB_URL PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
export PGHOST=/var/run/postgresql PGDATABASE=avuqo_universal_ci_synthetic
target=avuqo_universal_restore_ci_synthetic
schema=avuqo_universal_compact_candidate
sql(){ psql -X -v ON_ERROR_STOP=1 -qAt "$@"; }
[[ "$(sql -c 'select current_database()')" == "$PGDATABASE" ]]
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Commit a real nested membership in the disposable database before dumping.
sql <<'SQL'
do $$
declare s text:='awin:source-test:736:48599'; d text:=repeat('d',64); r jsonb:='{"id":"row-1","source_id":"source-test","run_id":"run-1","source_record_id":"sku-1","raw_data":{"feed_id":"48599","permitted_image_gallery":["synthetic"],"catalogue_classification":null},"normalized_data":{"merchantExternalId":"736","description":"synthetic description","raw":{"unknown":true}},"unknown":123}'; r2 jsonb; v jsonb; n integer; rejected boolean;
begin
 r2:=jsonb_set(r,'{id}','"row-2"');
 perform avuqo_universal_compact_candidate.begin_snapshot(s,'nested-ingestion-v1',d,repeat('e',64),2,'2026-01-01T00:00:00Z');
 v:=avuqo_universal_compact_candidate.append_nested_chunk(s,d,0,jsonb_build_array(r));
 if v->>'reused'<>'false' then raise exception 'nested first append'; end if;
 v:=avuqo_universal_compact_candidate.append_nested_chunk(s,d,0,jsonb_build_array(r));
 if v->>'reused'<>'true' then raise exception 'nested exact replay'; end if;
 rejected:=false;
 begin
  perform avuqo_universal_compact_candidate.append_nested_chunk(s,d,1,jsonb_build_array(jsonb_set(r,'{normalized_data,description}','"rollback-only"')));
 exception when unique_violation then rejected:=true; end;
 if not rejected then raise exception 'duplicate nested membership accepted'; end if;
 select count(*) into n from avuqo_universal_compact_candidate.nested_values where scope=s;
 if n<>4 then raise exception 'nested rollback leaked values'; end if;
 perform avuqo_universal_compact_candidate.append_nested_chunk(s,d,1,jsonb_build_array(r2));
 perform avuqo_universal_compact_candidate.seal_snapshot(s,'nested-ingestion-v1',d);
 select z into v from avuqo_universal_compact_candidate.restore_nested_page(s,d,null,1) z;
 if v is distinct from r then raise exception 'first nested recovery mismatch'; end if;
 select z into v from avuqo_universal_compact_candidate.restore_nested_page(s,d,'{"id":"row-1"}',1) z;
 if v is distinct from r2 then raise exception 'second nested recovery mismatch'; end if;
 select count(*) into n from avuqo_universal_compact_candidate.nested_refs where scope=s;
 if n<>8 then raise exception 'nested reference count mismatch'; end if;
end $$;
SQL
nested_query="select s.scope,s.digest,avuqo_universal_compact_candidate.restore_nested_page(s.scope,s.digest,null,250)::text from avuqo_universal_compact_candidate.snapshots s where s.sealed and s.version='nested-ingestion-v1' order by s.scope,s.digest"
sql -c "$nested_query" > "$tmp/nested-before"
[[ -s "$tmp/nested-before" ]]

# The native concurrency fixture creates a durable sealed synthetic snapshot.
query="select s.scope,s.version,s.digest,avuqo_universal_compact_candidate.restore_page(s.scope,s.version,s.digest,null,250)::text from avuqo_universal_compact_candidate.snapshots s where s.sealed order by s.scope,s.version,s.digest"
sql -c "$query" > "$tmp/before"
[[ -s "$tmp/before" ]]
pg_dump --format=custom --schema="$schema" --file="$tmp/archive" "$PGDATABASE"
createdb "$target"
pg_restore --exit-on-error --dbname="$target" "$tmp/archive"
sql -d "$target" -c "$query" > "$tmp/after"
cmp "$tmp/before" "$tmp/after"
sql -d "$target" -c "$nested_query" > "$tmp/nested-after"
cmp "$tmp/nested-before" "$tmp/nested-after"
[[ "$(sql -d "$target" -c 'select count(*) from avuqo_universal_compact_candidate.nested_refs')" == 8 ]]
[[ "$(sql -d "$target" -c 'select count(*) from avuqo_universal_compact_candidate.nested_values')" == 4 ]]
[[ "$(sql -d "$target" -c "select count(*) from avuqo_universal_compact_candidate.snapshots where sealed")" == "$(sql -c "select count(*) from avuqo_universal_compact_candidate.snapshots where sealed")" ]]
[[ "$(sql -d "$target" -c "select count(*) from avuqo_universal_compact_candidate.members")" == "$(sql -c "select count(*) from avuqo_universal_compact_candidate.members")" ]]
[[ "$(sql -d "$target" -c "select count(*) from avuqo_universal_compact_candidate.payloads")" == "$(sql -c "select count(*) from avuqo_universal_compact_candidate.payloads")" ]]
[[ "$(sql -d "$target" -c "select count(*) from unnest(array['anon','authenticated','service_role']) r where has_schema_privilege(r,'avuqo_universal_compact_candidate','USAGE') or has_function_privilege(r,'avuqo_universal_compact_candidate.restore_page(text,text,text,jsonb,integer)','EXECUTE')")" == 0 ]]
echo "Independent synthetic database restore matched sealed payloads, counts and denied grants"
