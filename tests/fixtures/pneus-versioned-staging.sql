-- Disposable PostgreSQL only. Use the actual journal and versioned migration.
do $$ begin
 if current_database()<>'avuqo_tyres_ci_synthetic' then raise exception 'Wrong database'; end if;
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create table public.feed_import_runs(id uuid primary key default gen_random_uuid(),created_by uuid not null,merchant_id text not null,merchant_name text not null,filename text not null,status text,permission_status text,total_count int,review_count int,excluded_count int);
create table public.large_feed_import_sessions(import_id uuid primary key references public.feed_import_runs(id),source_digest text not null);
grant select,insert on public.feed_import_runs,public.large_feed_import_sessions to service_role;
\ir ../../supabase/migrations/20261105145500_awin_bulk_job_journal.sql
insert into public.feed_import_runs values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000099','15236','Historical','GENAWIN__26513__PNEUS_AUTO_'||repeat('a',32)||'.csv.gz','private_review','unverified',1,0,1);
insert into public.large_feed_import_sessions values ('00000000-0000-4000-8000-000000000001',repeat('a',64));
insert into public.awin_bulk_import_jobs(advertiser_id,feed_id,state,snapshot_sha256,snapshot_object_key,validated_total,private_import_id,committed_rows,next_sequence,completed_at) values ('15236','26513','completed',repeat('a',64),'pneus-online/15236/26513/'||repeat('a',64)||'.csv.gz',1,'00000000-0000-4000-8000-000000000001',1,1,now());
-- Exercise the actual migration against an unfinished import. Expected error
-- rolls back the entire candidate; assert no schema objects were installed.
update public.awin_bulk_import_jobs set state='retryable' where snapshot_sha256=repeat('a',64);
\set ON_ERROR_STOP off
\ir ../../supabase/migrations/20261201211500_pneus_versioned_staging.sql
\set ON_ERROR_STOP on
do $$ begin
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='awin_bulk_import_jobs' and column_name='normalization_version')
 or to_regclass('public.awin_bulk_jobs_versioned_identity') is not null
 or to_regclass('public.awin_bulk_jobs_snapshot_identity') is null
 or not exists(select 1 from public.awin_bulk_import_jobs where state='retryable' and snapshot_sha256=repeat('a',64))
 then raise exception 'Unfinished import did not block entire version migration'; end if;
end $$;
update public.awin_bulk_import_jobs set state='completed' where snapshot_sha256=repeat('a',64);
\ir ../../supabase/migrations/20261201211500_pneus_versioned_staging.sql
-- The synthetic service role lacks BYPASSRLS, unlike Supabase's service role.
create policy fixture_service on public.awin_bulk_import_jobs for all to service_role using(true) with check(true);
set role service_role;
do $test$
declare a jsonb; b jsonb; owner_id uuid:='00000000-0000-4000-8000-000000000099';
begin
 if has_function_privilege('anon','public.stage_pneus_gbp_snapshot(text,integer,uuid)','execute') or has_function_privilege('authenticated','public.stage_pneus_gbp_snapshot(text,integer,uuid)','execute') then raise exception 'RPC exposed'; end if;
 a:=public.stage_pneus_gbp_snapshot(repeat('a',64),1,owner_id);
 b:=public.stage_pneus_gbp_snapshot(repeat('a',64),1,owner_id);
 if a->>'reused' is distinct from 'false' or b->>'reused' is distinct from 'true' or a->>'id' is distinct from b->>'id' then raise exception 'Bad idempotency'; end if;
 if (select count(*) from public.awin_bulk_import_jobs where snapshot_sha256=repeat('a',64))<>2 then raise exception 'Expected two versions'; end if;
 if not exists(select 1 from public.feed_import_runs where id='00000000-0000-4000-8000-000000000001' and status='private_review' and excluded_count=1) then raise exception 'Legacy run mutated'; end if;
 if (select count(*) from public.feed_import_runs)<>2 or (select count(*) from public.large_feed_import_sessions)<>2 then raise exception 'Orphan or duplicate staging'; end if;
 perform public.stage_pneus_gbp_snapshot(repeat('b',64),100000,owner_id);
 begin
  perform public.stage_pneus_gbp_snapshot(repeat('b',64),100001,owner_id);
  raise exception 'Expected row limit';
 exception when others then if sqlerrm<>'invalid Pneus snapshot' then raise; end if; end;
 begin
  update public.awin_bulk_import_jobs set normalization_version='legacy' where id=(a->>'id')::uuid;
  raise exception 'Expected immutable version';
 exception when others then if sqlerrm<>'immutable normalization version' then raise; end if; end;
 begin
  insert into public.awin_bulk_import_jobs(advertiser_id,feed_id,snapshot_sha256,snapshot_object_key,normalization_version) values('12715','93988',repeat('c',64),'test','gbp_v2');
  raise exception 'Expected scope rejection';
 exception when check_violation then null; end;
 insert into public.awin_bulk_import_jobs(advertiser_id,feed_id,snapshot_sha256,snapshot_object_key) values('12715','93988',repeat('c',64),'test');
 begin
  insert into public.awin_bulk_import_jobs(advertiser_id,feed_id,snapshot_sha256,snapshot_object_key) values('12715','93988',repeat('c',64),'test');
  raise exception 'Expected duplicate rejection';
 exception when unique_violation then null; end;
 begin
  insert into public.awin_bulk_import_jobs(advertiser_id,feed_id,snapshot_sha256,snapshot_object_key,private_import_id,normalization_version) values('15236','26513',repeat('d',64),'wrong','00000000-0000-4000-8000-000000000001','gbp_v2');
  raise exception 'Expected binding rejection';
 exception when others then if sqlerrm<>'invalid Pneus journal binding' then raise; end if; end;
end $test$;
reset role;
-- Force failure after run creation; the RPC must roll back the entire statement.
alter table public.large_feed_import_sessions add constraint synthetic_reject_digest check(source_digest<>repeat('f',64));
do $$ begin
 begin
  perform public.stage_pneus_gbp_snapshot(repeat('f',64),1,'00000000-0000-4000-8000-000000000099');
  raise exception 'Expected session failure';
 exception when check_violation then null; end;
 if exists(select 1 from public.feed_import_runs where filename like '%'||repeat('f',32)||'.csv.gz') then raise exception 'Orphan run'; end if;
end $$;
