-- Synthetic local-only fixture, executed in the existing isolated CI database.
-- Minimal schema contract for the actual general Awin migration; not full production schema parity.
begin;
do $guard$ begin
 if current_database()<>'avuqo_tyres_ci_synthetic' then raise exception 'Wrong database'; end if;
end $guard$;
do $guard$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $guard$;
create table public.feed_import_runs(id uuid primary key, merchant_id text, filename text, status text, permission_status text,total_count int,review_count int,excluded_count int);
create table public.large_feed_import_sessions(import_id uuid primary key, completed_at timestamptz,next_sequence int default 0,committed_count int default 0,review_count int default 0,excluded_count int default 0);
create table public.large_feed_import_chunks(import_id uuid,sequence int,digest text,row_count int,primary key(import_id,sequence));
create table public.feed_import_records(import_id uuid,merchant_id text,merchant_product_id text,awin_product_id text,title text,price numeric,currency text,brand text,category text,status text,reasons text[],image_url text,metadata jsonb,unique(import_id,merchant_product_id));
\ir ../../supabase/migrations/20261104201000_general_awin_feed_binding_hardening.sql
insert into public.feed_import_runs values ('00000000-0000-4000-8000-000000000001','15236','GENAWIN__26513__PNEUS_GBP_V2_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.csv.gz','importing','unverified',0,0,0);
insert into public.large_feed_import_sessions(import_id) values ('00000000-0000-4000-8000-000000000001');
do $$
declare
 run_id uuid := '00000000-0000-4000-8000-000000000001';
 payload jsonb := '[{"merchant_id":"15236","merchant_product_id":"synthetic-gbp","title":"Synthetic tyre","price":"89.99","currency":"GBP","status":"review","reasons":[],"metadata":{"feed_id":"26513","source_format":"awin-csv","permission_status":"unverified","source_image_rights_confirmed":false,"source_currency_explicit":false,"currency_source":"pneus_uk_programme_gbp_private_only","release_approved":false}}]';
 result jsonb;
begin
 if has_function_privilege('anon','public.append_general_awin_feed_chunk(uuid,integer,text,jsonb)','execute') or has_function_privilege('authenticated','public.append_general_awin_feed_chunk(uuid,integer,text,jsonb)','execute') or not has_function_privilege('service_role','public.append_general_awin_feed_chunk(uuid,integer,text,jsonb)','execute') then raise exception 'Unexpected execute grants'; end if;
 result:=public.append_general_awin_feed_chunk(run_id,0,repeat('a',64),payload);
 if result->>'committed' is distinct from '1' then raise exception 'GBP batch did not commit'; end if;
 result:=public.append_general_awin_feed_chunk(run_id,0,repeat('a',64),payload);
 if result->>'duplicate_retry' is distinct from 'true' then raise exception 'Retry not idempotent'; end if;
 begin
  perform public.append_general_awin_feed_chunk(run_id,1,repeat('b',64),payload);
  raise exception 'Expected duplicate rejection';
 exception when others then
  if sqlerrm <> 'Duplicate merchant product IDs across batches' then raise; end if;
 end;
 begin
  perform public.append_general_awin_feed_chunk(run_id,1,repeat('b',64),jsonb_set(jsonb_set(payload,'{0,merchant_product_id}','"wrong-feed"'),'{0,metadata,feed_id}','"99999"'));
  raise exception 'Expected feed binding rejection';
 exception when others then
  if sqlerrm <> 'Invalid row identity, source format or rights status' then raise; end if;
 end;
 result:=public.append_general_awin_feed_chunk(run_id,1,repeat('c',64),jsonb_set(jsonb_set(jsonb_set(payload,'{0,merchant_product_id}','"synthetic-eur"'),'{0,currency}','"EUR"'),'{0,status}','"excluded"'));
 if result->>'committed' is distinct from '2' then raise exception 'Second batch failed'; end if;
 result:=public.finish_general_awin_feed_import(run_id,2);
 if result->>'review' is distinct from '1' or result->>'excluded' is distinct from '1' then raise exception 'Incorrect final counts'; end if;
 if not exists(select 1 from public.feed_import_records where import_id=run_id and currency='GBP' and price=89.99 and status='review' and metadata->>'currency_source'='pneus_uk_programme_gbp_private_only' and metadata->>'release_approved'='false') then raise exception 'GBP provenance not preserved'; end if;
 if not exists(select 1 from public.feed_import_runs where id=run_id and status='private_review' and permission_status='unverified') then raise exception 'Private finish failed'; end if;
end $$;
rollback;
