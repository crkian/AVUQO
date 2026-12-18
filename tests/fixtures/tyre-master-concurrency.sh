#!/usr/bin/env bash
set -euo pipefail
export PGHOST=/var/run/postgresql PGDATABASE=avuqo_tyre_master_ci_synthetic
unset DATABASE_URL SUPABASE_DB_URL PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD
psql -X -v ON_ERROR_STOP=1 <<'SQL' &
begin;
select avuqo_tyre_master_private.link_reviewed_candidate('concurrent-synthetic','04006381333931','12715','93988','race-a',repeat('a',64));
select pg_sleep(2);
commit;
SQL
a=$!
psql -X -v ON_ERROR_STOP=1 <<'SQL' &
select avuqo_tyre_master_private.link_reviewed_candidate('concurrent-synthetic','04006381333931','15236','26513','race-b',repeat('b',64));
SQL
b=$!
wait "$a"
wait "$b"
psql -X -v ON_ERROR_STOP=1 <<'SQL'
do $test$
begin
 if (select count(*) from avuqo_tyre_master_private.masters)<>1
 or (select count(*) from avuqo_tyre_master_private.supplier_products)<>2
 or (select count(*) from avuqo_tyre_master_private.observations)<>2 then
 raise exception 'Concurrent reconciliation produced incorrect counts';
 end if;
 if (select count(distinct master_id) from avuqo_tyre_master_private.supplier_products)<>1 then
 raise exception 'Concurrent suppliers did not share master';
 end if;
end;
$test$;
SQL
