#!/usr/bin/env bash
set -Eeuo pipefail
[[ "$(id -un)" == postgres && "${PGHOST:-}" == /var/run/postgresql && "${PGDATABASE:-}" == avuqo_tyres_ci_synthetic ]] || exit 1
[[ -z "${PGHOSTADDR:-}" && -z "${DATABASE_URL:-}" && -z "${SUPABASE_DB_URL:-}" && -z "${PGSERVICE:-}" && -z "${PGSERVICEFILE:-}" ]] || exit 1
p(){ psql -X -v ON_ERROR_STOP=1 -h /var/run/postgresql -U postgres -d avuqo_tyres_ci_synthetic "$@"; }
tmp=$(mktemp -d)
pid=''
trap 'if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -rf "$tmp"' EXIT
export PGAPPNAME=avuqo_pneus_stage_a
p >"$tmp/a" 2>&1 <<'SQL' &
begin;
select public.stage_pneus_gbp_snapshot(repeat('e',64),1,'00000000-0000-4000-8000-000000000099');
select pg_sleep(6);
commit;
SQL
pid=$!
held=false
for i in $(seq 1 40); do
 if [[ "$(p -Atqc "select exists(select 1 from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='avuqo_pneus_stage_a' and l.locktype='advisory' and l.granted)")" == t ]]; then held=true; break; fi
 sleep 0.1
done
[[ "$held" == true ]] || { cat "$tmp/a"; exit 1; }
export PGAPPNAME=avuqo_pneus_stage_b
if p >"$tmp/b" 2>&1 <<'SQL'
set lock_timeout='300ms';
select public.stage_pneus_gbp_snapshot(repeat('e',64),1,'00000000-0000-4000-8000-000000000099');
SQL
then echo 'FAIL: concurrent staging bypassed lock'; exit 1; fi
grep -q 'lock timeout' "$tmp/b" || { cat "$tmp/b"; exit 1; }
wait "$pid" || { cat "$tmp/a"; exit 1; }
pid=''
p <<'SQL'
do $$ declare r jsonb; begin
 r:=public.stage_pneus_gbp_snapshot(repeat('e',64),1,'00000000-0000-4000-8000-000000000099');
 if r->>'reused' is distinct from 'true' then raise exception 'Retry did not reuse'; end if;
 if (select count(*) from public.awin_bulk_import_jobs where snapshot_sha256=repeat('e',64))<>1 or (select count(*) from public.feed_import_runs where filename='GENAWIN__26513__PNEUS_GBP_V2_'||repeat('e',32)||'.csv.gz')<>1 or (select count(*) from public.large_feed_import_sessions where source_digest=repeat('e',64))<>1 then raise exception 'Duplicate or orphan'; end if;
end $$;
drop function public.stage_pneus_gbp_snapshot(text,integer,uuid);
drop table public.awin_bulk_import_jobs;
drop function public.guard_awin_bulk_version();
drop table public.large_feed_import_sessions;
drop table public.feed_import_runs;
SQL
echo 'PNEUS_VERSIONED_NATIVE_CONCURRENCY_PASS'
