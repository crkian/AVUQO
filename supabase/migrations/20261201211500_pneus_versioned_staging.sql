-- Private Pneus versioned staging; preserve every historical run.
begin;
-- Coordinated cutover only: pause new captures and drain existing jobs first.
-- Acquire the journal lock before checking state to prevent a competing claim.
set local lock_timeout='5s';
lock table public.awin_bulk_import_jobs in access exclusive mode;
lock table public.feed_import_runs, public.large_feed_import_sessions in share mode;
do $release$
begin
 if exists(select 1 from public.awin_bulk_import_jobs where advertiser_id='15236' and feed_id='26513' and state in ('running','retryable','snapshot_ready')) then
  raise exception 'Pneus version release blocked: unfinished private imports';
 end if;
 if exists(
  select 1 from public.awin_bulk_import_jobs j
  left join public.feed_import_runs r on r.id=j.private_import_id
  left join public.large_feed_import_sessions s on s.import_id=r.id
  where j.advertiser_id='15236' and j.feed_id='26513' and j.snapshot_sha256 is not null
  and (j.snapshot_sha256 !~ '^[a-f0-9]{64}$' or r.merchant_id is distinct from '15236' or s.source_digest is distinct from j.snapshot_sha256
   or j.snapshot_object_key is distinct from 'pneus-online/15236/26513/'||j.snapshot_sha256||'.csv.gz'
   or (r.filename is distinct from 'GENAWIN__26513__PNEUS_AUTO_'||left(j.snapshot_sha256,32)||'.csv.gz'
   and r.filename is distinct from 'GENAWIN__26513__PNEUS_GBP_V2_'||left(j.snapshot_sha256,32)||'.csv.gz'))
 ) then raise exception 'Pneus version release blocked: historical binding mismatch'; end if;
end $release$;
alter table public.awin_bulk_import_jobs add column normalization_version text not null default 'legacy';
update public.awin_bulk_import_jobs j set normalization_version='gbp_v2'
from public.feed_import_runs r
where j.private_import_id=r.id and j.advertiser_id='15236' and j.feed_id='26513'
and r.merchant_id='15236' and r.filename='GENAWIN__26513__PNEUS_GBP_V2_'||left(j.snapshot_sha256,32)||'.csv.gz';
alter table public.awin_bulk_import_jobs add constraint awin_bulk_version_scope check (
 normalization_version='legacy' or (normalization_version='gbp_v2' and advertiser_id='15236' and feed_id='26513' and snapshot_sha256 is not null));
create unique index awin_bulk_jobs_versioned_identity on public.awin_bulk_import_jobs(advertiser_id,feed_id,snapshot_sha256,normalization_version) where snapshot_sha256 is not null;
drop index public.awin_bulk_jobs_snapshot_identity;
create function public.guard_awin_bulk_version() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' then
 if new.normalization_version is distinct from old.normalization_version then raise exception 'immutable normalization version'; end if;
 if old.advertiser_id='15236' and old.feed_id='26513' and old.snapshot_sha256 is not null and
 (new.advertiser_id,new.feed_id,new.snapshot_sha256,new.snapshot_object_key,new.private_import_id) is distinct from
 (old.advertiser_id,old.feed_id,old.snapshot_sha256,old.snapshot_object_key,old.private_import_id) then raise exception 'immutable Pneus snapshot binding'; end if;
 end if;
 if new.advertiser_id='15236' and new.feed_id='26513' and new.snapshot_sha256 is not null then
  if new.snapshot_object_key is distinct from 'pneus-online/15236/26513/'||new.snapshot_sha256||'.csv.gz'
   or not exists(select 1 from public.feed_import_runs r join public.large_feed_import_sessions s on s.import_id=r.id
     where r.id=new.private_import_id and r.merchant_id='15236' and s.source_digest=new.snapshot_sha256
     and r.filename='GENAWIN__26513__PNEUS_'||case when new.normalization_version='gbp_v2' then 'GBP_V2_' else 'AUTO_' end||left(new.snapshot_sha256,32)||'.csv.gz')
  then raise exception 'invalid Pneus journal binding'; end if;
 end if;
 return new;
end $$;
create trigger awin_bulk_version_guard before insert or update on public.awin_bulk_import_jobs for each row execute function public.guard_awin_bulk_version();
revoke all on function public.guard_awin_bulk_version() from public,anon,authenticated;
create function public.stage_pneus_gbp_snapshot(p_digest text,p_rows integer,p_owner uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.awin_bulk_import_jobs%rowtype; run_id uuid; path text;
begin
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_rows is null or p_rows not between 1 and 100000 or p_owner is null then raise exception 'invalid Pneus snapshot'; end if;
 path := 'pneus-online/15236/26513/'||p_digest||'.csv.gz';
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pneus-gbp:'||p_digest,0));
 select * into j from public.awin_bulk_import_jobs where advertiser_id='15236' and feed_id='26513' and snapshot_sha256=p_digest and normalization_version='gbp_v2';
 if found then
 if j.snapshot_object_key is distinct from path or j.validated_total is distinct from p_rows or not exists (
 select 1 from public.feed_import_runs r join public.large_feed_import_sessions s on s.import_id=r.id
 where r.id=j.private_import_id and r.merchant_id='15236' and r.filename='GENAWIN__26513__PNEUS_GBP_V2_'||left(p_digest,32)||'.csv.gz' and s.source_digest=p_digest
 ) then raise exception 'invalid existing Pneus binding'; end if;
 return jsonb_build_object('id',j.id,'state',j.state,'reused',true);
 end if;
 insert into public.feed_import_runs(created_by,merchant_id,merchant_name,filename,status,permission_status,total_count,review_count,excluded_count)
 values(p_owner,'15236','Tyres Pneus Online UK','GENAWIN__26513__PNEUS_GBP_V2_'||left(p_digest,32)||'.csv.gz','importing','unverified',0,0,0) returning id into run_id;
 insert into public.large_feed_import_sessions(import_id,source_digest) values(run_id,p_digest);
 insert into public.awin_bulk_import_jobs(advertiser_id,feed_id,state,snapshot_sha256,snapshot_object_key,observed_rows,validated_total,private_import_id,normalization_version)
 values('15236','26513','snapshot_ready',p_digest,path,p_rows,p_rows,run_id,'gbp_v2') returning * into j;
 return jsonb_build_object('id',j.id,'state',j.state,'reused',false);
end $$;
revoke all on function public.stage_pneus_gbp_snapshot(text,integer,uuid) from public,anon,authenticated;
grant execute on function public.stage_pneus_gbp_snapshot(text,integer,uuid) to service_role;
commit;
