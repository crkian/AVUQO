\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create role service_role;
create table public.awin_shopping_release_reviews(offer_id uuid,status text,approved_at timestamptz,source_id uuid,source_offer_id text,advertiser_id text,reviewed_currency text,reviewed_price numeric,reviewed_feed_digest text,reviewed_offer_at timestamptz);
create table public.offers(id uuid,product_id uuid,merchant_id uuid,source_id uuid,source_offer_id text,title text,raw_data jsonb,status text,currency text,price numeric,stock_status text,match_confidence numeric,valid_from timestamptz,valid_until timestamptz,last_seen_at timestamptz);
create table public.products(id uuid,brand text,model text,status text,slug text);
create table public.merchants(id uuid,name text,metadata jsonb,status text);
create table public.sources(id uuid,connector_key text,status text,sync_enabled boolean,credential_status text,metadata jsonb);
create table public.affiliate_programs(provider text,region text,external_account_id text,metadata jsonb);
create table public.system_controls(control_key text,enabled boolean);
insert into public.system_controls values ('source_ingestion',true),('shopping_publishing',true),('global_emergency_stop',false);
insert into public.products values ('00000000-0000-0000-0000-000000000101','Test brand','Test model','active','test-product');
insert into public.merchants values ('00000000-0000-0000-0000-000000000201','Retailer one','{"external_id":"123"}','active'),('00000000-0000-0000-0000-000000000202','Retailer two','{"external_id":"456"}','active');
insert into public.sources values ('00000000-0000-0000-0000-000000000301','awin','active',true,'ready','{"publication_permission":"verified","price_evidence_status":"verified"}');
insert into public.affiliate_programs select 'awin','GB',x,'{"publication_approved":"true","owner_joined_accepted_attestation":{"membership_status":"accepted"}}'::jsonb from unnest(array['123','456']) x;
insert into public.offers
select ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,'00000000-0000-0000-0000-000000000101',case when i=40 then '00000000-0000-0000-0000-000000000202' else '00000000-0000-0000-0000-000000000201' end::uuid,'00000000-0000-0000-0000-000000000301',(case when i=40 then '456' else '123' end)||':'||i,'Furniture title',jsonb_build_object('merchant_product_id',i::text,'live_feed_digest','digest','live_feed_verified_at',now(),'catalogue_classification',jsonb_build_object('status',case when i=42 then 'needs_review' else 'classified' end,'department',case when i=43 then 'tech' else 'home' end,'subcategory',case when i=1 then 'Lighting' else 'Furniture' end)),'active','GBP',i,'in_stock',0.99,null,null,now() from generate_series(1,44) i;
insert into public.awin_shopping_release_reviews select id,case when price=44 then 'held' else 'approved' end,now(),source_id,source_offer_id,split_part(source_offer_id,':',1),'GBP',price,'digest',now() from public.offers;
\ir ../../docs/sql/shopping_catalogue_subcategory_candidate.sql
do $$
declare ids uuid[];
begin
 if has_function_privilege('anon','public.shopping_catalogue_subcategory_page_ids(text,text,text,text,text,integer,integer)','EXECUTE') or has_function_privilege('authenticated','public.shopping_catalogue_subcategory_page_ids(text,text,text,text,text,integer,integer)','EXECUTE') or not has_function_privilege('service_role','public.shopping_catalogue_subcategory_page_ids(text,text,text,text,text,integer,integer)','EXECUTE') then raise exception 'ACL mismatch'; end if;
 select array_agg(offer_id) into ids from public.shopping_catalogue_subcategory_page_ids('home','Furniture','','123','price-low',0,37);
 if cardinality(ids) is distinct from 37 or ids[1] is distinct from '00000000-0000-0000-0000-000000000002'::uuid then raise exception 'exact first page mismatch: %',ids; end if;
 select array_agg(offer_id) into ids from public.shopping_catalogue_subcategory_page_ids('home','Furniture','','123','price-low',36,37);
 if cardinality(ids) is distinct from 3 or ids[1] is distinct from '00000000-0000-0000-0000-000000000038'::uuid then raise exception 'exact second page mismatch: %',ids; end if;
 select array_agg(offer_id) into ids from public.shopping_catalogue_subcategory_page_ids('home','Furniture','','456','price-high',0,37);
 if ids is distinct from array['00000000-0000-0000-0000-000000000040'::uuid] then raise exception 'retailer mismatch'; end if;
 if exists(select 1 from public.shopping_catalogue_subcategory_page_ids('home','furniture')) then raise exception 'case mismatch accepted'; end if;
 if exists(select 1 from public.shopping_catalogue_subcategory_page_ids('home','Furniture','no-match')) then raise exception 'search mismatch'; end if;
 update public.system_controls set enabled=true where control_key='global_emergency_stop';
 if exists(select 1 from public.shopping_catalogue_subcategory_page_ids('home','Furniture')) then raise exception 'emergency gate bypass'; end if;
end $$;
rollback;
