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
# The native concurrency fixture creates a durable sealed synthetic snapshot.
query="select s.scope,s.version,s.digest,avuqo_universal_compact_candidate.restore_page(s.scope,s.version,s.digest,null,250)::text from avuqo_universal_compact_candidate.snapshots s where s.sealed order by s.scope,s.version,s.digest"
sql -c "$query" > "$tmp/before"
[[ -s "$tmp/before" ]]
pg_dump --format=custom --schema="$schema" --file="$tmp/archive" "$PGDATABASE"
createdb "$target"
pg_restore --exit-on-error --dbname="$target" "$tmp/archive"
sql -d "$target" -c "$query" > "$tmp/after"
cmp "$tmp/before" "$tmp/after"
[[ "$(sql -d "$target" -c "select count(*) from avuqo_universal_compact_candidate.snapshots where sealed")" == "$(sql -c "select count(*) from avuqo_universal_compact_candidate.snapshots where sealed")" ]]
[[ "$(sql -d "$target" -c "select count(*) from avuqo_universal_compact_candidate.members")" == "$(sql -c "select count(*) from avuqo_universal_compact_candidate.members")" ]]
[[ "$(sql -d "$target" -c "select count(*) from avuqo_universal_compact_candidate.payloads")" == "$(sql -c "select count(*) from avuqo_universal_compact_candidate.payloads")" ]]
[[ "$(sql -d "$target" -c "select count(*) from unnest(array['anon','authenticated','service_role']) r where has_schema_privilege(r,'avuqo_universal_compact_candidate','USAGE') or has_function_privilege(r,'avuqo_universal_compact_candidate.restore_page(text,text,text,jsonb,integer)','EXECUTE')")" == 0 ]]
echo "Independent synthetic database restore matched sealed payloads, counts and denied grants"
