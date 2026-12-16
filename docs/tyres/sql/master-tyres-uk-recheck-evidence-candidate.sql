-- Candidate only; reconcile current deployed recheck definition before installation.
-- Capture the exact recheck cohort, not stale metadata or an inferred raw-feed row.
-- This private evidence is not a technical approval or source receipt by itself.
begin;
create table avuqo_tyre_master_private.tyres_uk_recheck_evidence (
 snapshot_digest text not null check(snapshot_digest ~ '^[a-f0-9]{64}$'),
 record_id text not null, import_id text not null, sku text not null,
 observed_at timestamptz not null, payload jsonb not null,
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 primary key(snapshot_digest,record_id),
 unique(snapshot_digest,sku)
);
alter table avuqo_tyre_master_private.tyres_uk_recheck_evidence enable row level security;
revoke all on avuqo_tyre_master_private.tyres_uk_recheck_evidence from public,anon,authenticated,service_role;
create function avuqo_tyre_master_private.capture_tyres_uk_recheck(
 d text,r text,i text,s text,t timestamptz,p jsonb
) returns text language plpgsql security invoker set search_path=pg_catalog as $cap$
declare h text; existing record;
begin
 if d is null or r is null or i is null or s is null or t is null or p is null or jsonb_typeof(p) is distinct from 'object' or coalesce(p->>'source_row_sha256','') !~ '^[a-f0-9]{64}$' then raise exception 'Incomplete tyre capture'; end if;
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-tyres-uk-recheck-v1','12715','93988',d,r,i,s,p)::text,'UTF8')),'hex');
 insert into avuqo_tyre_master_private.tyres_uk_recheck_evidence values(d,r,i,s,t,p,h)
 on conflict(snapshot_digest,record_id) do nothing;
 select * into existing from avuqo_tyre_master_private.tyres_uk_recheck_evidence where snapshot_digest=d and record_id=r;
 if not found or existing.fingerprint is distinct from h or existing.payload is distinct from p
 or existing.import_id is distinct from i or existing.sku is distinct from s then raise exception 'Conflicting tyre recheck evidence'; end if;
 return s;
end;
$cap$;
revoke all on function avuqo_tyre_master_private.capture_tyres_uk_recheck(text,text,text,text,timestamptz,jsonb) from public,anon,authenticated,service_role;
-- Candidate only; native acceptance required.
create or replace function public.recheck_tyres_uk_exact_private_batch(
 p_digest text,p_products jsonb)
returns table(sku text)
language plpgsql security definer set search_path='' as $function$
declare v_observed timestamptz;
begin
 if p_digest is null or p_products is null or p_digest !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_products)<>'array'
  or jsonb_array_length(p_products) not between 1 and 1200 then
  raise exception 'Invalid exact tyre source cohort';
 end if;
 select observed_at into v_observed
 from public.awin_tyre_live_observations where advertiser_id='12715'
 and feed_id='93988' and snapshot_sha256=p_digest
 and provenance='current_authenticated_awin_full_download'
 order by observed_at desc limit 1;
 if v_observed is null or v_observed<now()-interval '15 minutes'
    or v_observed>now()+interval '2 minutes' then
  raise exception 'Fresh authenticated tyre feed receipt required';
 end if;
 if not exists (select 1 from public.sources s join public.affiliate_programs a
   on a.provider='awin' and a.region='GB' and a.external_account_id='12715'
   where s.connector_key='awin' and s.status='active' and s.sync_enabled=true
   and s.credential_status='ready'
   and s.metadata->>'owner_attested_release_enabled'='true'
   and a.metadata->>'publication_approved'='true'
   and a.metadata->'owner_joined_accepted_attestation'->>'membership_status'='accepted')
 then raise exception 'Approved tyre source unavailable'; end if;
 if (select count(*) from public.system_controls c where
    (c.control_key='source_ingestion' and c.enabled=true)
    or (c.control_key='global_emergency_stop' and c.enabled=false))<>2
 then raise exception 'Tyre ingestion stopped'; end if;
 if exists (select 1 from jsonb_to_recordset(p_products) as d(sku text) group by d.sku having count(*)>1) then
  raise exception 'Duplicate tyre source identity';
 end if;
 -- Serialise the bounded reconciliation cohorts. Do not replay an older receipt.
 perform pg_catalog.pg_advisory_xact_lock(12715,93988);
 if exists(select 1 from public.awin_tyre_live_observations o where o.advertiser_id='12715' and o.feed_id='93988' and o.observed_at>v_observed) then
  raise exception 'Newer authenticated tyre receipt exists';
 end if;
 return query
 with fresh as (
  select distinct on (v.sku) v.*
  from jsonb_to_recordset(p_products) as v(
   sku text,title text,price numeric,link text,image text,stock text,images jsonb,technical_candidate jsonb,source_row_sha256 text)
  where length(v.sku) between 1 and 250
   and length(v.title) between 1 and 500
   and v.price>0 and v.price<=100000 and v.price=round(v.price,2)
   and v.stock in ('in_stock','available','low_stock')
   and v.image ~ '^https://[^/]+/'
   and length(v.image)<=2048
   and jsonb_typeof(v.images)='array'
   and (
    (v.link ~ '^https://(www[.])?awin1[.]com/pclick[.]php[?]'
      and v.link ~ '([?]|&)m=12715(&|$)'
      and v.link ~ '([?]|&)a=3135746(&|$)'
      and v.link ~ '([?]|&)p=[^&]+')
    or
    (v.link ~ '^https://(www[.])?awin1[.]com/cread[.]php[?]'
      and v.link ~ '([?]|&)awinmid=12715(&|$)'
      and v.link ~ '([?]|&)awinaffid=3135746(&|$)')
   )
  order by v.sku,v.price
 ), locked as materialized (
  select f.id, f.price as previous_price, fresh.*
  from public.feed_import_records f join fresh on f.merchant_product_id=fresh.sku and f.title=fresh.title
  where f.merchant_id='12715' and f.status='review' and f.reviewed_at is null
   and f.currency='GBP' and f.price>0 and f.metadata->>'feed_id'='93988'
   and f.metadata->>'tracking_link_verified'='true'
   and not exists(select 1 from public.feed_import_records other where other.merchant_id=f.merchant_id
    and other.merchant_product_id=f.merchant_product_id and other.metadata->>'feed_id'='93988'
    and other.status='review' and other.reviewed_at is null and other.id<>f.id)
   and not exists(select 1 from public.awin_tyre_live_observations o where o.advertiser_id='12715' and o.feed_id='93988'
    and o.snapshot_sha256=f.metadata->>'live_feed_digest' and o.observed_at>v_observed)
  order by f.id for update of f
 ), updated as (
  update public.feed_import_records f set
   price=fresh.price,
   image_url=fresh.image,
   metadata=coalesce(f.metadata,'{}'::jsonb)||jsonb_build_object(
    'live_feed_verified_at',v_observed,
    'live_feed_digest',p_digest,
    'live_feed_verification','exact_authenticated_feed_digest_rechecked',
    'verified_awin_deep_link',fresh.link,
    'tracking_link_verified',true,
    'source_image_rights_confirmed',true,
    'source_image_permission_basis','owner_attested_accepted_programmes_2026_11_17',
    'source_currency_explicit',true,
    'availability',fresh.stock,
    'supplied_image_gallery',fresh.images,
    'listing_kind','physical_product',
    'tyre_unit_price_only',true,
    'tyre_vehicle_fitment_verified',false,
    'tyre_installed_price_verified',false)
   || jsonb_build_object(
    'tyre_technical_spec_candidate',case when
     fresh.technical_candidate->'cross_checked_against_description'='true'::jsonb
     and f.metadata->'tyre_size_conflict'='false'::jsonb
     and jsonb_typeof(fresh.technical_candidate->'width_mm')='number'
     and jsonb_typeof(fresh.technical_candidate->'aspect_ratio')='number'
     and jsonb_typeof(fresh.technical_candidate->'rim_inches')='number'
     and fresh.technical_candidate->'width_mm'=f.metadata->'tyre_size_candidate'->'width_mm'
     and fresh.technical_candidate->'aspect_ratio'=f.metadata->'tyre_size_candidate'->'aspect_ratio'
     and fresh.technical_candidate->'rim_inches'=f.metadata->'tyre_size_candidate'->'rim_inches'
     and fresh.technical_candidate->>'load_index_candidate' ~ '^[0-9]{2,3}(/[0-9]{2,3})?$'
     and fresh.technical_candidate->>'speed_rating_candidate' ~ '^[A-Z]$'
     then jsonb_build_object('source_columns','custom_1...custom_5','cross_checked_against_description',true,
      'width_mm',fresh.technical_candidate->'width_mm','aspect_ratio',fresh.technical_candidate->'aspect_ratio',
      'rim_inches',fresh.technical_candidate->'rim_inches','load_index_candidate',fresh.technical_candidate->'load_index_candidate',
      'speed_rating_candidate',fresh.technical_candidate->'speed_rating_candidate','snapshot_sha256',p_digest,'observed_at',v_observed,
      'load_index_verified',false,'speed_rating_verified',false,'fitment_verified',false,'season_verified',false,'tyre_label_verified',false,'fitted_price_verified',false)
     else null end,
    'load_index_candidate',null,'speed_rating_candidate',null,'load_index_verified',false,'speed_rating_verified',false)
  from locked fresh where f.id=fresh.id and f.merchant_id='12715'
   and f.status='review' and f.reviewed_at is null
   and f.merchant_product_id=fresh.sku
   and f.title=fresh.title and f.price=fresh.previous_price
   and f.currency='GBP' and f.metadata->>'feed_id'='93988'
   and f.metadata->>'tracking_link_verified'='true'
  returning f.id::text as record_id,f.merchant_product_id,fresh.previous_price,f.price as new_price,f.import_id::text as import_id,
   jsonb_build_object('title',fresh.title,'price',fresh.price,'link',fresh.link,'image',fresh.image,
   'stock',fresh.stock,'images',fresh.images,'technical_candidate',fresh.technical_candidate,'source_row_sha256',fresh.source_row_sha256) as capture_payload
 ), audited as (
  insert into public.awin_tyre_private_price_changes(record_id,sku,previous_price,new_price,snapshot_sha256,observed_at)
  select u.record_id,u.merchant_product_id,u.previous_price,u.new_price,p_digest,v_observed
  from updated u where u.previous_price<>u.new_price
  returning record_id
 )
 select distinct avuqo_tyre_master_private.capture_tyres_uk_recheck(p_digest,u.record_id,u.import_id,u.merchant_product_id,v_observed,u.capture_payload) from updated u;
end;
$function$;
revoke all on function public.recheck_tyres_uk_exact_private_batch(text,jsonb)
 from public,anon,authenticated;
grant execute on function public.recheck_tyres_uk_exact_private_batch(text,jsonb)
 to service_role;


commit;
 then raise exception 'Incomplete tyre capture'; end if;
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-tyres-uk-recheck-v1','12715','93988',d,r,i,s,p)::text,'UTF8')),'hex');
 insert into avuqo_tyre_master_private.tyres_uk_recheck_evidence values(d,r,i,s,t,p,h)
 on conflict(snapshot_digest,record_id) do nothing;
 select * into existing from avuqo_tyre_master_private.tyres_uk_recheck_evidence where snapshot_digest=d and record_id=r;
 if not found or existing.fingerprint is distinct from h or existing.payload is distinct from p
 or existing.import_id is distinct from i or existing.sku is distinct from s then raise exception 'Conflicting tyre recheck evidence'; end if;
 return s;
end;
$cap$;
revoke all on function avuqo_tyre_master_private.capture_tyres_uk_recheck(text,text,text,text,timestamptz,jsonb) from public,anon,authenticated,service_role;
-- Candidate only; native acceptance required.
create or replace function public.recheck_tyres_uk_exact_private_batch(
 p_digest text,p_products jsonb)
returns table(sku text)
language plpgsql security definer set search_path='' as $function$
declare v_observed timestamptz;
begin
 if p_digest is null or p_products is null or p_digest !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_products)<>'array'
  or jsonb_array_length(p_products) not between 1 and 1200 then
  raise exception 'Invalid exact tyre source cohort';
 end if;
 select observed_at into v_observed
 from public.awin_tyre_live_observations where advertiser_id='12715'
 and feed_id='93988' and snapshot_sha256=p_digest
 and provenance='current_authenticated_awin_full_download'
 order by observed_at desc limit 1;
 if v_observed is null or v_observed<now()-interval '15 minutes'
    or v_observed>now()+interval '2 minutes' then
  raise exception 'Fresh authenticated tyre feed receipt required';
 end if;
 if not exists (select 1 from public.sources s join public.affiliate_programs a
   on a.provider='awin' and a.region='GB' and a.external_account_id='12715'
   where s.connector_key='awin' and s.status='active' and s.sync_enabled=true
   and s.credential_status='ready'
   and s.metadata->>'owner_attested_release_enabled'='true'
   and a.metadata->>'publication_approved'='true'
   and a.metadata->'owner_joined_accepted_attestation'->>'membership_status'='accepted')
 then raise exception 'Approved tyre source unavailable'; end if;
 if (select count(*) from public.system_controls c where
    (c.control_key='source_ingestion' and c.enabled=true)
    or (c.control_key='global_emergency_stop' and c.enabled=false))<>2
 then raise exception 'Tyre ingestion stopped'; end if;
 if exists (select 1 from jsonb_to_recordset(p_products) as d(sku text) group by d.sku having count(*)>1) then
  raise exception 'Duplicate tyre source identity';
 end if;
 -- Serialise the bounded reconciliation cohorts. Do not replay an older receipt.
 perform pg_catalog.pg_advisory_xact_lock(12715,93988);
 if exists(select 1 from public.awin_tyre_live_observations o where o.advertiser_id='12715' and o.feed_id='93988' and o.observed_at>v_observed) then
  raise exception 'Newer authenticated tyre receipt exists';
 end if;
 return query
 with fresh as (
  select distinct on (v.sku) v.*
  from jsonb_to_recordset(p_products) as v(
   sku text,title text,price numeric,link text,image text,stock text,images jsonb,technical_candidate jsonb,source_row_sha256 text)
  where length(v.sku) between 1 and 250
   and length(v.title) between 1 and 500
   and v.price>0 and v.price<=100000 and v.price=round(v.price,2)
   and v.stock in ('in_stock','available','low_stock')
   and v.image ~ '^https://[^/]+/'
   and length(v.image)<=2048
   and jsonb_typeof(v.images)='array'
   and (
    (v.link ~ '^https://(www[.])?awin1[.]com/pclick[.]php[?]'
      and v.link ~ '([?]|&)m=12715(&|$)'
      and v.link ~ '([?]|&)a=3135746(&|$)'
      and v.link ~ '([?]|&)p=[^&]+')
    or
    (v.link ~ '^https://(www[.])?awin1[.]com/cread[.]php[?]'
      and v.link ~ '([?]|&)awinmid=12715(&|$)'
      and v.link ~ '([?]|&)awinaffid=3135746(&|$)')
   )
  order by v.sku,v.price
 ), locked as materialized (
  select f.id, f.price as previous_price, fresh.*
  from public.feed_import_records f join fresh on f.merchant_product_id=fresh.sku and f.title=fresh.title
  where f.merchant_id='12715' and f.status='review' and f.reviewed_at is null
   and f.currency='GBP' and f.price>0 and f.metadata->>'feed_id'='93988'
   and f.metadata->>'tracking_link_verified'='true'
   and not exists(select 1 from public.feed_import_records other where other.merchant_id=f.merchant_id
    and other.merchant_product_id=f.merchant_product_id and other.metadata->>'feed_id'='93988'
    and other.status='review' and other.reviewed_at is null and other.id<>f.id)
   and not exists(select 1 from public.awin_tyre_live_observations o where o.advertiser_id='12715' and o.feed_id='93988'
    and o.snapshot_sha256=f.metadata->>'live_feed_digest' and o.observed_at>v_observed)
  order by f.id for update of f
 ), updated as (
  update public.feed_import_records f set
   price=fresh.price,
   image_url=fresh.image,
   metadata=coalesce(f.metadata,'{}'::jsonb)||jsonb_build_object(
    'live_feed_verified_at',v_observed,
    'live_feed_digest',p_digest,
    'live_feed_verification','exact_authenticated_feed_digest_rechecked',
    'verified_awin_deep_link',fresh.link,
    'tracking_link_verified',true,
    'source_image_rights_confirmed',true,
    'source_image_permission_basis','owner_attested_accepted_programmes_2026_11_17',
    'source_currency_explicit',true,
    'availability',fresh.stock,
    'supplied_image_gallery',fresh.images,
    'listing_kind','physical_product',
    'tyre_unit_price_only',true,
    'tyre_vehicle_fitment_verified',false,
    'tyre_installed_price_verified',false)
   || jsonb_build_object(
    'tyre_technical_spec_candidate',case when
     fresh.technical_candidate->'cross_checked_against_description'='true'::jsonb
     and f.metadata->'tyre_size_conflict'='false'::jsonb
     and jsonb_typeof(fresh.technical_candidate->'width_mm')='number'
     and jsonb_typeof(fresh.technical_candidate->'aspect_ratio')='number'
     and jsonb_typeof(fresh.technical_candidate->'rim_inches')='number'
     and fresh.technical_candidate->'width_mm'=f.metadata->'tyre_size_candidate'->'width_mm'
     and fresh.technical_candidate->'aspect_ratio'=f.metadata->'tyre_size_candidate'->'aspect_ratio'
     and fresh.technical_candidate->'rim_inches'=f.metadata->'tyre_size_candidate'->'rim_inches'
     and fresh.technical_candidate->>'load_index_candidate' ~ '^[0-9]{2,3}(/[0-9]{2,3})?$'
     and fresh.technical_candidate->>'speed_rating_candidate' ~ '^[A-Z]$'
     then jsonb_build_object('source_columns','custom_1...custom_5','cross_checked_against_description',true,
      'width_mm',fresh.technical_candidate->'width_mm','aspect_ratio',fresh.technical_candidate->'aspect_ratio',
      'rim_inches',fresh.technical_candidate->'rim_inches','load_index_candidate',fresh.technical_candidate->'load_index_candidate',
      'speed_rating_candidate',fresh.technical_candidate->'speed_rating_candidate','snapshot_sha256',p_digest,'observed_at',v_observed,
      'load_index_verified',false,'speed_rating_verified',false,'fitment_verified',false,'season_verified',false,'tyre_label_verified',false,'fitted_price_verified',false)
     else null end,
    'load_index_candidate',null,'speed_rating_candidate',null,'load_index_verified',false,'speed_rating_verified',false)
  from locked fresh where f.id=fresh.id and f.merchant_id='12715'
   and f.status='review' and f.reviewed_at is null
   and f.merchant_product_id=fresh.sku
   and f.title=fresh.title and f.price=fresh.previous_price
   and f.currency='GBP' and f.metadata->>'feed_id'='93988'
   and f.metadata->>'tracking_link_verified'='true'
  returning f.id::text as record_id,f.merchant_product_id,fresh.previous_price,f.price as new_price,f.import_id::text as import_id,
   jsonb_build_object('title',fresh.title,'price',fresh.price,'link',fresh.link,'image',fresh.image,
   'stock',fresh.stock,'images',fresh.images,'technical_candidate',fresh.technical_candidate,'source_row_sha256',fresh.source_row_sha256) as capture_payload
 ), audited as (
  insert into public.awin_tyre_private_price_changes(record_id,sku,previous_price,new_price,snapshot_sha256,observed_at)
  select u.record_id,u.merchant_product_id,u.previous_price,u.new_price,p_digest,v_observed
  from updated u where u.previous_price<>u.new_price
  returning record_id
 )
 select distinct avuqo_tyre_master_private.capture_tyres_uk_recheck(p_digest,u.record_id,u.import_id,u.merchant_product_id,v_observed,u.capture_payload) from updated u;
end;
$function$;
revoke all on function public.recheck_tyres_uk_exact_private_batch(text,jsonb)
 from public,anon,authenticated;
grant execute on function public.recheck_tyres_uk_exact_private_batch(text,jsonb)
 to service_role;


commit;
