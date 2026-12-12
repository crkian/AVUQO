\set ON_ERROR_STOP on
-- Disposable local-only acceptance of the actual pending conversion migration.
do $$ begin
 if current_database()<>'avuqo_conversion_ci_synthetic' then raise exception 'synthetic database required'; end if;
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create table public.feed_import_runs(id uuid primary key,merchant_id text,status text,permission_status text);
create table public.feed_import_records(import_id uuid,merchant_id text,merchant_product_id text,metadata jsonb,status text,currency text,price numeric,title text,image_url text);
create table public.sources(id uuid primary key,connector_key text,status text,sync_enabled boolean,credential_status text,metadata jsonb);
create table public.affiliate_programs(provider text,region text,external_account_id text,metadata jsonb);
create table public.offers(id uuid primary key default gen_random_uuid(),source_id uuid,source_offer_id text,raw_data jsonb);
create table public.system_controls(control_key text primary key,enabled boolean);
\ir retail-conversion-baseline.sql
-- Recreate the exact installed function body from the frozen baseline.
select replace(pg_get_functiondef('public.fixture_baseline_conversion(integer,integer)'::regprocedure),'public.fixture_baseline_conversion(','public.next_awin_catalogue_conversion(') \gexec
revoke all on function public.next_awin_catalogue_conversion(integer,integer) from public,anon,authenticated;
grant execute on function public.next_awin_catalogue_conversion(integer,integer) to service_role;
-- Exercise the actual guarded release wrapper, not just the edited historical migration.
\ir ../../docs/sql/retail_conversion_optimisation_release_candidate.sql
do $release_assert$ begin
 if (select prosrc from pg_proc where oid='public.next_awin_catalogue_conversion(integer,integer)'::regprocedure) not like '%fresh as materialized%' then raise exception 'release optimisation not installed'; end if;
end $release_assert$;
begin;
insert into public.sources values('00000000-0000-4000-8000-000000000001','awin','active',true,'ready','{"publication_permission":"verified","price_evidence_status":"verified"}');
insert into public.system_controls values('source_ingestion',true),('global_emergency_stop',false);
create temporary table fixture_pairs(advertiser text,feed text,slot integer,run_id uuid default gen_random_uuid());
insert into fixture_pairs(advertiser,feed,slot) values
 ('496','89987',0),('736','48599',1),('77952','103580',2),('77952','109051',2),('77952','109652',2),('77952','119210',2),
 ('31539','74135',3),('45747','F1356',4),('45747','109997',4),('101445','F5142',5),('101445','96428',5),('131305','F5200',6),('130141','F4553',7);
insert into public.affiliate_programs select distinct 'awin','GB',advertiser,'{"owner_joined_accepted_attestation":{"membership_status":"accepted"},"publication_approved":true}'::jsonb from fixture_pairs;
insert into public.feed_import_runs select run_id,advertiser,'private_review','unverified' from fixture_pairs;
insert into public.feed_import_records
 select run_id,advertiser,'sku-'||feed,jsonb_build_object(
 'feed_id',feed,'live_feed_digest',repeat('a',64),'live_feed_verified_at',to_char((now()-interval '1 minute') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'live_feed_verification','exact_authenticated_feed_digest_rechecked','tracking_link_verified',true,'verified_awin_deep_link','https://www.awin1.com/pclick.php?m='||advertiser||'&a=3135746&p=1',
 'source_image_rights_confirmed',true,'listing_kind','physical_product','availability','in_stock','source_currency_explicit',true,'currency_source','feed_column'),
 'review','GBP',19.99,'Synthetic physical product','https://example.invalid/product.png' from fixture_pairs;
-- Unrelated specialist rows can be plentiful and fresh, but must never enter
-- the ordinary retail queue. Include a realistic relative number of decoys.
insert into public.affiliate_programs values('awin','GB','12715','{"owner_joined_accepted_attestation":{"membership_status":"accepted"},"publication_approved":true}');
insert into public.feed_import_runs values('00000000-0000-4000-8000-000000000002','12715','private_review','unverified');
insert into public.feed_import_records
 select '00000000-0000-4000-8000-000000000002','12715','tyre-'||g,
 jsonb_set(metadata,'{feed_id}','"93988"'),'review','GBP',89.99,'Synthetic tyre','https://example.invalid/tyre.png'
 from (select metadata from public.feed_import_records where merchant_id='496' limit 1) t cross join generate_series(1,4000) g;
create index fixture_fresh_conversion_idx on public.feed_import_records ((metadata->>'live_feed_verified_at'))
 where status='review' and metadata->>'live_feed_verification'='exact_authenticated_feed_digest_rechecked';
analyze public.feed_import_records;
\ir retail-conversion-matched-benchmark.sql
do $$
declare f record; c record; n int;
begin
 for f in select * from fixture_pairs order by slot,feed loop
  -- Temporarily isolate a single eligible cohort; every exact pair must work.
  update public.feed_import_runs set status=case when id=f.run_id then 'private_review' else 'importing' end;
  select * into c from public.next_awin_catalogue_conversion(f.slot,20);
  if c.import_id is distinct from f.run_id or c.advertiser is distinct from f.advertiser or c.feed is distinct from f.feed or c.merchant_product_ids is distinct from array['sku-'||f.feed] then raise exception 'exact pair omitted: %:%',f.advertiser,f.feed; end if;
 end loop;
 update public.feed_import_runs set status='private_review';
 for n in 0..7 loop
  select * into c from public.next_awin_catalogue_conversion(n,20);
  if not exists(select 1 from fixture_pairs where advertiser=c.advertiser and feed=c.feed and slot=n) then raise exception 'rotation slot failed: %',n; end if;
 end loop;
 -- Fresh exact-looking rows from specialist feeds remain outside every slot.
 update public.feed_import_runs set status='importing' where merchant_id<>'12715';
 if exists(select 1 from public.next_awin_catalogue_conversion(0,50)) then raise exception 'specialist feed entered ordinary conversion'; end if;
 update public.feed_import_runs set status='private_review';
 -- A malformed observation time must be rejected without poisoning the queue.
 insert into public.feed_import_records
 select import_id,merchant_id,'malformed-time',jsonb_set(metadata,'{live_feed_verified_at}','"zz-invalid"'),status,currency,price,title,image_url
 from public.feed_import_records where merchant_id='496' limit 1;
 if exists(select 1 from public.next_awin_catalogue_conversion(0,50) q where 'malformed-time'=any(q.merchant_product_ids)) then raise exception 'malformed time admitted'; end if;
 -- Exact duplicate SKU observation cannot duplicate the output.
 insert into public.feed_import_records select * from public.feed_import_records where merchant_id='496' and merchant_product_id='sku-89987';
 select * into c from public.next_awin_catalogue_conversion(0,1);
 if cardinality(c.merchant_product_ids)<>1 or c.advertiser<>'496' then raise exception 'bounded distinct SKU failed'; end if;
 -- Already-current canonical evidence must not keep occupying conversion capacity.
 insert into public.offers(source_id,source_offer_id,raw_data)
 select '00000000-0000-4000-8000-000000000001',merchant_id||':'||merchant_product_id,metadata from public.feed_import_records where merchant_id='496' and merchant_product_id='sku-89987' limit 1;
 select * into c from public.next_awin_catalogue_conversion(0,20);
 if c.advertiser='496' then raise exception 'already converted repeated'; end if;
 update public.feed_import_runs set status='importing' where merchant_id<>'45747';
 update public.feed_import_records set title='Disney synthetic kit' where merchant_id='45747' and metadata->>'feed_id'='F1356';
 select * into c from public.next_awin_catalogue_conversion(4,20);
 if c.feed is distinct from '109997' then raise exception 'franchise exclusion or standard feed failed'; end if;
 update public.feed_import_records set metadata=jsonb_set(metadata,'{source_image_rights_confirmed}','false') where merchant_id='45747' and metadata->>'feed_id'='109997';
 if exists(select 1 from public.next_awin_catalogue_conversion(4,20)) then raise exception 'missing image rights admitted'; end if;
 update public.feed_import_records set metadata=jsonb_set(metadata,'{source_image_rights_confirmed}','true') where merchant_id='45747';
 update public.feed_import_records set metadata=jsonb_set(metadata,'{live_feed_verified_at}',to_jsonb(to_char((now()-interval '1 hour') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))) where merchant_id='45747';
 if exists(select 1 from public.next_awin_catalogue_conversion(4,20)) then raise exception 'stale evidence admitted'; end if;
 -- Restore fresh standard feed and reject programme or stock evidence loss.
 update public.feed_import_records set metadata=jsonb_set(metadata,'{live_feed_verified_at}',to_jsonb(to_char((now()-interval '1 minute') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))) where merchant_id='45747';
 update public.affiliate_programs set metadata=jsonb_set(metadata,'{publication_approved}','false') where external_account_id='45747';
 if exists(select 1 from public.next_awin_catalogue_conversion(4,20)) then raise exception 'programme rights bypass'; end if;
 update public.affiliate_programs set metadata=jsonb_set(metadata,'{publication_approved}','true') where external_account_id='45747';
 update public.feed_import_records set metadata=jsonb_set(metadata,'{availability}','"out_of_stock"') where merchant_id='45747';
 if exists(select 1 from public.next_awin_catalogue_conversion(4,20)) then raise exception 'out-of-stock row admitted'; end if;
 update public.feed_import_runs set status='private_review';
 update public.system_controls set enabled=true where control_key='global_emergency_stop';
 if exists(select 1 from public.next_awin_catalogue_conversion(0,20)) then raise exception 'emergency stop bypass'; end if;
 update public.system_controls set enabled=false where control_key='global_emergency_stop';
 if exists(select 1 from public.next_awin_catalogue_conversion(8,20)) or exists(select 1 from public.next_awin_catalogue_conversion(0,51)) then raise exception 'invalid queue bounds accepted'; end if;
 if has_function_privilege('anon','public.next_awin_catalogue_conversion(integer,integer)','EXECUTE') or has_function_privilege('authenticated','public.next_awin_catalogue_conversion(integer,integer)','EXECUTE') or not has_function_privilege('service_role','public.next_awin_catalogue_conversion(integer,integer)','EXECUTE') then raise exception 'unexpected queue grants'; end if;
end $$;
rollback;

-- Rehearse the real rollback only after all candidate acceptance checks pass.
\ir ../../docs/rollback/retail_conversion_optimisation_rollback.sql
do $rollback_assert$ begin
 if (select md5(prosrc) from pg_proc where oid='public.next_awin_catalogue_conversion(integer,integer)'::regprocedure) is distinct from 'e953e702fb8379880f6ddac449202f03' then raise exception 'rollback body mismatch'; end if;
end $rollback_assert$;
-- Confirm the same guarded release can be reapplied after restoration.
\ir ../../docs/sql/retail_conversion_optimisation_release_candidate.sql
do $reapply_assert$ begin
 if (select prosrc from pg_proc where oid='public.next_awin_catalogue_conversion(integer,integer)'::regprocedure) not like '%fresh as materialized%' then raise exception 'reapply failed'; end if;
end $reapply_assert$;
