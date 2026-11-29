-- Candidate only: do not install until exact live function parity and isolated PostgreSQL acceptance.
-- Preserve historical prices and reconcile only exact authenticated current-feed identities.
create table if not exists public.awin_tyre_private_price_changes(
 id bigint generated always as identity primary key,
 record_id text not null,
 sku text not null,
 previous_price numeric not null check(previous_price>0),
 new_price numeric not null check(new_price>0 and new_price<=100000),
 snapshot_sha256 text not null check(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 observed_at timestamptz not null,
 recorded_at timestamptz not null default now(),
 check(previous_price<>new_price)
);
alter table public.awin_tyre_private_price_changes enable row level security;
revoke all on public.awin_tyre_private_price_changes from public,anon,authenticated,service_role;
grant select on public.awin_tyre_private_price_changes to service_role;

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
   sku text,title text,price numeric,link text,image text,stock text,images jsonb)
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
  from locked fresh where f.id=fresh.id and f.merchant_id='12715'
   and f.status='review' and f.reviewed_at is null
   and f.merchant_product_id=fresh.sku
   and f.title=fresh.title and f.price=fresh.previous_price
   and f.currency='GBP' and f.metadata->>'feed_id'='93988'
   and f.metadata->>'tracking_link_verified'='true'
  returning f.id::text as record_id,f.merchant_product_id,fresh.previous_price,f.price as new_price
 ), audited as (
  insert into public.awin_tyre_private_price_changes(record_id,sku,previous_price,new_price,snapshot_sha256,observed_at)
  select u.record_id,u.merchant_product_id,u.previous_price,u.new_price,p_digest,v_observed
  from updated u where u.previous_price<>u.new_price
  returning record_id
 )
 select distinct u.merchant_product_id from updated u;
end;
$function$;
revoke all on function public.recheck_tyres_uk_exact_private_batch(text,jsonb)
 from public,anon,authenticated;
grant execute on function public.recheck_tyres_uk_exact_private_batch(text,jsonb)
 to service_role;

