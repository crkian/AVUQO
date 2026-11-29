#!/usr/bin/env bash
# Run only in the disposable local CI database; never against production.
set -Eeuo pipefail
[[ "$(id -un)" == postgres && "${PGHOST:-}" == /var/run/postgresql && "${PGDATABASE:-}" == avuqo_tyres_ci_synthetic ]] || exit 1
[[ -z "${PGHOSTADDR:-}" && -z "${DATABASE_URL:-}" && -z "${SUPABASE_DB_URL:-}" && -z "${PGSERVICE:-}" && -z "${PGSERVICEFILE:-}" ]] || exit 1
p(){ psql -X -v ON_ERROR_STOP=1 -h /var/run/postgresql -U postgres -d avuqo_tyres_ci_synthetic "$@"; }
tmp=$(mktemp -d)
pid=''
trap 'if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -rf "$tmp"' EXIT
p <<'SQL'
insert into public.awin_tyre_live_observations(advertiser_id,feed_id,snapshot_sha256,row_count,observed_at)
values ('12715','93988',repeat('d',64),1000,now()-interval '1 minute');
insert into public.feed_import_records(merchant_id,merchant_product_id,title,price,currency,status,metadata)
values ('12715','race','Synthetic tyre race',100,'GBP','review','{"feed_id":"93988","tracking_link_verified":true}');
SQL
# Session A owns the real reconciliation advisory lock until its price update commits.
# Session B must wait, then see the committed price and avoid a duplicate audit.
payload='[{"sku":"race","title":"Synthetic tyre race","price":110,"link":"https://www.awin1.com/pclick.php?m=12715&a=3135746&p=synthetic","image":"https://static.tyres.net/test.png","stock":"in_stock","images":[]}]'
export PGAPPNAME=avuqo_tyre_ci_session_a
p -v payload="$payload" >"$tmp/a.log" 2>&1 <<'SQL' &
begin;
select * from public.recheck_tyres_uk_exact_private_batch(repeat('d',64), :'payload'::jsonb);
select pg_sleep(6);
commit;
SQL
pid=$!
held=false
for i in $(seq 1 40); do
 if [[ "$(p -Atqc "select exists(select 1 from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='avuqo_tyre_ci_session_a' and l.locktype='advisory' and l.classid=12715 and l.objid=93988 and l.granted)")" == t ]]; then held=true; break; fi
 sleep 0.1
done
[[ "$held" == true ]] || { cat "$tmp/a.log"; exit 1; }
export PGAPPNAME=avuqo_tyre_ci_session_b
# A short lock timeout proves a concurrent transaction cannot bypass the lock.
if p -v payload="$payload" >"$tmp/b.log" 2>&1 <<'SQL'
set lock_timeout='300ms';
select * from public.recheck_tyres_uk_exact_private_batch(repeat('d',64), :'payload'::jsonb);
SQL
then echo 'FAIL: concurrent call bypassed lock'; exit 1; fi
grep -q 'lock timeout' "$tmp/b.log" || { cat "$tmp/b.log"; exit 1; }
wait "$pid" || { cat "$tmp/a.log"; exit 1; }
pid=''
# Retry after commit: identical evidence must not add a second audit.
p -v payload="$payload" <<'SQL'
select * from public.recheck_tyres_uk_exact_private_batch(repeat('d',64), :'payload'::jsonb);
do $$ begin
 if (select price from public.feed_import_records where merchant_product_id='race')<>110 then raise exception 'Incorrect final price'; end if;
 if (select count(*) from public.awin_tyre_private_price_changes where sku='race' and previous_price=100 and new_price=110)<>1 then raise exception 'Missing or duplicate audit'; end if;
 if (select count(*) from public.awin_tyre_private_price_changes where sku='race')<>1 then raise exception 'Unexpected extra audit'; end if;
end $$;
SQL
echo 'TYRE_NATIVE_TWO_SESSION_LOCK_AND_REPLAY_PASS'
