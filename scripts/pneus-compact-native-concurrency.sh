#!/usr/bin/env bash
set -Eeuo pipefail
[[ "$(id -un)" == postgres && "${PGHOST:-}" == /var/run/postgresql && "${PGDATABASE:-}" == avuqo_tyres_ci_synthetic ]] || exit 1
[[ -z "${PGHOSTADDR:-}" && -z "${DATABASE_URL:-}" && -z "${SUPABASE_DB_URL:-}" && -z "${PGSERVICE:-}" && -z "${PGSERVICEFILE:-}" ]] || exit 1
p(){ psql -X -v ON_ERROR_STOP=1 -h /var/run/postgresql -U postgres -d avuqo_tyres_ci_synthetic "$@"; }
tmp=$(mktemp -d)
pid=''
trap 'if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -rf "$tmp"' EXIT
p <<'SQL'
insert into storage.objects values('awin-bulk-private-snapshots','pneus-online/15236/26513/'||repeat('d',64)||'.csv.gz');
select avuqo_compact_shadow.begin_compact_first(repeat('d',64),'gbp_v2',1,0,'2026-11-25T12:46:00Z');
SQL
export PGAPPNAME=avuqo_compact_chunk_a
p >"$tmp/a" 2>&1 <<'SQL' &
begin;
select avuqo_compact_shadow.append_compact_first_chunk(repeat('d',64),'gbp_v2',0,jsonb_build_array((select payload from avuqo_compact_shadow.read_sealed_compact_first(repeat('c',64),'gbp_v2','',1))));
select pg_sleep(6);
commit;
SQL
pid=$!
held=false
for i in $(seq 1 40); do
 if [[ "$(p -Atqc "select exists(select 1 from pg_stat_activity where application_name='avuqo_compact_chunk_a' and wait_event='PgSleep')")" == t ]]; then held=true; break; fi
 sleep 0.1
done
[[ "$held" == true ]] || { cat "$tmp/a"; exit 1; }
export PGAPPNAME=avuqo_compact_chunk_b
if p >"$tmp/b" 2>&1 <<'SQL'
set lock_timeout='300ms';
select avuqo_compact_shadow.append_compact_first_chunk(repeat('d',64),'gbp_v2',0,jsonb_build_array((select payload from avuqo_compact_shadow.read_sealed_compact_first(repeat('c',64),'gbp_v2','',1))));
SQL
then echo 'FAIL: concurrent chunk bypassed row lock'; exit 1; fi
grep -q 'lock timeout' "$tmp/b" || { cat "$tmp/b"; exit 1; }
wait "$pid" || { cat "$tmp/a"; exit 1; }
pid=''
p <<'SQL'
do $test$
declare r jsonb; a jsonb; d text:=repeat('d',64);
begin
 select payload into strict a from avuqo_compact_shadow.read_sealed_compact_first(repeat('c',64),'gbp_v2','',1);
 r:=avuqo_compact_shadow.append_compact_first_chunk(d,'gbp_v2',0,jsonb_build_array(a));
 if r->>'reused' is distinct from 'true' then raise exception 'concurrent retry not reused'; end if;
 if (select count(*) from avuqo_compact_shadow.compact_first_chunks where digest=d)<>1 or (select count(*) from avuqo_compact_shadow.compact_first_memberships where digest=d)<>1 then raise exception 'duplicate concurrent writes'; end if;
 begin
  perform avuqo_compact_shadow.append_compact_first_chunk(d,'gbp_v2',0,jsonb_build_array(a||'{"merchant_product_id":"changed"}'));
  raise exception 'conflicting concurrent retry admitted';
 exception when check_violation then null; end;
 if avuqo_compact_shadow.seal_compact_first(d,'gbp_v2')<>1 then raise exception 'seal failed'; end if;
 if (select payload from avuqo_compact_shadow.read_sealed_compact_first(d,'gbp_v2')) is distinct from a then raise exception 'restored payload differs'; end if;
end $test$;
SQL
# Competing fresh registrations use the actual candidate functions retained by the fixture.
p <<'SQL'
insert into storage.objects values
 ('awin-bulk-private-snapshots','pneus-online/15236/26513/'||repeat('e',64)||'.csv.gz'),
 ('awin-bulk-private-snapshots','pneus-online/15236/26513/'||repeat('f',64)||'.csv.gz');
SQL
export PGAPPNAME=avuqo_capture_register_a
p >"$tmp/register-a" 2>&1 <<'SQL' &
begin;
select avuqo_compact_shadow.register_pneus_capture(repeat('e',64),1,0);
select pg_sleep(6);
commit;
SQL
pid=$!
held=false
for i in $(seq 1 40); do
 if [[ "$(p -Atqc "select exists(select 1 from pg_stat_activity where application_name='avuqo_capture_register_a' and wait_event='PgSleep')")" == t ]]; then held=true; break; fi
 sleep 0.1
done
[[ "$held" == true ]] || { cat "$tmp/register-a"; exit 1; }
export PGAPPNAME=avuqo_capture_register_b
for digest in e f; do
 if p -v digest="$digest" >"$tmp/register-b" 2>&1 <<'SQL'
set lock_timeout='300ms';
select avuqo_compact_shadow.register_pneus_capture(repeat(:'digest',64),1,0);
SQL
 then echo 'FAIL: concurrent registration bypassed admission lock'; exit 1; fi
 grep -q 'lock timeout' "$tmp/register-b" || { cat "$tmp/register-b"; exit 1; }
done
wait "$pid" || { cat "$tmp/register-a"; exit 1; }
pid=''
p <<'SQL'
do $registration$
declare d text:=repeat('e',64); r jsonb; t timestamptz;
begin
 select observed_at into strict t from avuqo_compact_shadow.compact_first_snapshots where digest=d and normalization_version='gbp_v2';
 r:=avuqo_compact_shadow.register_pneus_capture(d,1,0);
 if r->>'reused' is distinct from 'true' or (r->>'created_at')::timestamptz is distinct from t then raise exception 'concurrent registration identity lost'; end if;
 begin
  perform avuqo_compact_shadow.register_pneus_capture(repeat('f',64),1,0);
  raise exception 'second competing manifest accepted';
 exception when check_violation then null; end;
 if (select count(*) from avuqo_compact_shadow.compact_first_snapshots where normalization_version='gbp_v2' and sealed_at is null)<>1 then raise exception 'duplicate pending registration'; end if;
 if avuqo_compact_shadow.next_pneus_capture()->>'snapshot_sha256' is distinct from d then raise exception 'pending capture undiscoverable'; end if;
 if exists(select 1 from public.feed_import_records) then raise exception 'legacy rows written'; end if;
end $registration$;
drop schema avuqo_compact_shadow cascade;
drop schema storage cascade;
drop table public.feed_import_records;
alter table public.large_feed_import_sessions drop column completed_at,drop column committed_count;
SQL
echo 'PNEUS_COMPACT_NATIVE_CONCURRENCY_PASS'
echo 'PNEUS_COMPACT_REGISTRATION_CONCURRENCY_PASS'
