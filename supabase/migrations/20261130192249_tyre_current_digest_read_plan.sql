-- Current receipt is a scalar InitPlan, making the existing partial digest index usable.
-- Project the expensive toasted JSON once per row, preserving all source/rights/price gates.
-- No new tables, grants, publication or freshness changes. Existing security mode preserved.

CREATE OR REPLACE FUNCTION public.get_verified_tyres_uk_brand_facets(p_width integer DEFAULT NULL::integer, p_profile integer DEFAULT NULL::integer, p_rim integer DEFAULT NULL::integer)
 RETURNS TABLE(brand text, listing_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with current_feed as(
  select snapshot_sha256,observed_at
  from public.awin_tyre_live_observations
  where advertiser_id='12715' and feed_id='93988'
   and observed_at>=now()-interval '2 hours'
   and observed_at<=now()+interval '2 minutes'
  order by observed_at desc limit 1
 )
 select min(btrim(f.brand)),count(distinct f.merchant_product_id)
 from public.feed_import_records f
 cross join lateral jsonb_to_record(case when jsonb_typeof(f.metadata)='object' then f.metadata else '{}'::jsonb end) as m(tracking_link_verified text, source_image_rights_confirmed text, availability text, listing_kind text, verified_awin_deep_link text, tyre_size_conflict text, tyre_size_candidate jsonb)
 where f.metadata->>'live_feed_digest'=(select snapshot_sha256 from current_feed) and f.merchant_id='12715' and f.status='review' and f.reviewed_at is null
  and f.metadata->>'feed_id'='93988' and f.currency='GBP' and f.price>0
  and f.metadata->>'live_feed_verification'='exact_authenticated_feed_digest_rechecked'
  and m.tracking_link_verified='true'
  and m.source_image_rights_confirmed='true'
  and m.availability in ('in_stock','available','low_stock')
  and m.listing_kind='physical_product'
  and f.image_url ~ '^https://(static[.]tyres[.]net|images2[.]productserve[.]com)/'
  and (
   (m.verified_awin_deep_link ~ '^https://(www[.])?awin1[.]com/pclick[.]php[?]'
    and m.verified_awin_deep_link ~ '([?]|&)m=12715(&|$)'
    and m.verified_awin_deep_link ~ '([?]|&)a=3135746(&|$)')
   or
   (m.verified_awin_deep_link ~ '^https://(www[.])?awin1[.]com/cread[.]php[?]'
    and m.verified_awin_deep_link ~ '([?]|&)awinmid=12715(&|$)'
    and m.verified_awin_deep_link ~ '([?]|&)awinaffid=3135746(&|$)')
  )
  and exists(select 1 from public.sources s where s.connector_key='awin'
   and s.status='active' and s.sync_enabled=true
   and s.credential_status='ready' and s.metadata->>'owner_attested_release_enabled'='true')
  and exists(select 1 from public.affiliate_programs a where a.provider='awin'
   and a.region='GB' and a.external_account_id='12715'
   and a.metadata->>'publication_approved'='true'
   and a.metadata->'owner_joined_accepted_attestation'->>'membership_status'='accepted')
  and (select count(*) from public.system_controls c where
   (c.control_key='source_ingestion' and c.enabled=true)
   or (c.control_key='global_emergency_stop' and c.enabled=false))=2
  and ((p_width is null and p_profile is null and p_rim is null) or coalesce(m.tyre_size_conflict,'false')<>'true')
  and (p_width is null or (case when pg_input_is_valid(m.tyre_size_candidate->>'width_mm','integer') then (m.tyre_size_candidate->>'width_mm')::integer end)=p_width)
  and (p_profile is null or (case when pg_input_is_valid(m.tyre_size_candidate->>'aspect_ratio','integer') then (m.tyre_size_candidate->>'aspect_ratio')::integer end)=p_profile)
  and (p_rim is null or (case when pg_input_is_valid(m.tyre_size_candidate->>'rim_inches','integer') then (m.tyre_size_candidate->>'rim_inches')::integer end)=p_rim)

 and nullif(btrim(f.brand),'') is not null and length(btrim(f.brand))<=80
 group by lower(btrim(f.brand)) order by lower(btrim(f.brand));
$function$;
revoke all on function public.get_verified_tyres_uk_brand_facets(integer,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_verified_tyres_uk_brand_facets(integer,integer,integer) to service_role;

CREATE OR REPLACE FUNCTION public.get_verified_tyres_uk_shop_filtered(p_width integer DEFAULT NULL::integer, p_profile integer DEFAULT NULL::integer, p_rim integer DEFAULT NULL::integer, p_limit integer DEFAULT 48, p_offset integer DEFAULT 0, p_brand text DEFAULT ''::text, p_sort text DEFAULT 'name'::text)
 RETURNS TABLE(sku text, title text, brand text, price numeric, image_url text, affiliate_url text, images jsonb, width integer, profile integer, rim integer, supplier_category text, observed_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with current_feed as(
  select snapshot_sha256,observed_at
  from public.awin_tyre_live_observations
  where advertiser_id='12715' and feed_id='93988'
   and observed_at>=now()-interval '2 hours'
   and observed_at<=now()+interval '2 minutes'
  order by observed_at desc limit 1
 )
 select f.merchant_product_id,f.title,f.brand,f.price,f.image_url,
  m.verified_awin_deep_link,
  coalesce(f.metadata->'supplied_image_gallery','[]'::jsonb),
  case when m.tyre_size_conflict='true' then null
   else (case when pg_input_is_valid(m.tyre_size_candidate->>'width_mm','integer') then (m.tyre_size_candidate->>'width_mm')::integer end) end,
  case when m.tyre_size_conflict='true' then null
   else (case when pg_input_is_valid(m.tyre_size_candidate->>'aspect_ratio','integer') then (m.tyre_size_candidate->>'aspect_ratio')::integer end) end,
  case when m.tyre_size_conflict='true' then null
   else (case when pg_input_is_valid(m.tyre_size_candidate->>'rim_inches','integer') then (m.tyre_size_candidate->>'rim_inches')::integer end) end,
  f.category,(select observed_at from current_feed)
 from public.feed_import_records f
 cross join lateral jsonb_to_record(case when jsonb_typeof(f.metadata)='object' then f.metadata else '{}'::jsonb end) as m(tracking_link_verified text, source_image_rights_confirmed text, availability text, listing_kind text, verified_awin_deep_link text, tyre_size_conflict text, tyre_size_candidate jsonb)
 where f.metadata->>'live_feed_digest'=(select snapshot_sha256 from current_feed) and f.merchant_id='12715' and f.status='review' and f.reviewed_at is null
  and f.metadata->>'feed_id'='93988' and f.currency='GBP' and f.price>0
  and f.metadata->>'live_feed_verification'='exact_authenticated_feed_digest_rechecked'
  and m.tracking_link_verified='true'
  and m.source_image_rights_confirmed='true'
  and m.availability in ('in_stock','available','low_stock')
  and m.listing_kind='physical_product'
  and f.image_url ~ '^https://(static[.]tyres[.]net|images2[.]productserve[.]com)/'
  and (
   (m.verified_awin_deep_link ~ '^https://(www[.])?awin1[.]com/pclick[.]php[?]'
    and m.verified_awin_deep_link ~ '([?]|&)m=12715(&|$)'
    and m.verified_awin_deep_link ~ '([?]|&)a=3135746(&|$)')
   or
   (m.verified_awin_deep_link ~ '^https://(www[.])?awin1[.]com/cread[.]php[?]'
    and m.verified_awin_deep_link ~ '([?]|&)awinmid=12715(&|$)'
    and m.verified_awin_deep_link ~ '([?]|&)awinaffid=3135746(&|$)')
  )
  and exists(select 1 from public.sources s where s.connector_key='awin'
   and s.status='active' and s.sync_enabled=true
   and s.credential_status='ready' and s.metadata->>'owner_attested_release_enabled'='true')
  and exists(select 1 from public.affiliate_programs a where a.provider='awin'
   and a.region='GB' and a.external_account_id='12715'
   and a.metadata->>'publication_approved'='true'
   and a.metadata->'owner_joined_accepted_attestation'->>'membership_status'='accepted')
  and (select count(*) from public.system_controls c where
   (c.control_key='source_ingestion' and c.enabled=true)
   or (c.control_key='global_emergency_stop' and c.enabled=false))=2
  and ((p_width is null and p_profile is null and p_rim is null) or coalesce(m.tyre_size_conflict,'false')<>'true')
  and (p_width is null or (case when pg_input_is_valid(m.tyre_size_candidate->>'width_mm','integer') then (m.tyre_size_candidate->>'width_mm')::integer end)=p_width)
  and (p_profile is null or (case when pg_input_is_valid(m.tyre_size_candidate->>'aspect_ratio','integer') then (m.tyre_size_candidate->>'aspect_ratio')::integer end)=p_profile)
  and (p_rim is null or (case when pg_input_is_valid(m.tyre_size_candidate->>'rim_inches','integer') then (m.tyre_size_candidate->>'rim_inches')::integer end)=p_rim)
 and (coalesce(btrim(p_brand),'')='' or lower(btrim(f.brand))=lower(btrim(p_brand)))
 order by case when p_sort='price-low' then f.price end asc,case when p_sort='price-high' then f.price end desc,f.title,f.merchant_product_id
 limit least(greatest(coalesce(p_limit,48),1),100)
 offset least(greatest(coalesce(p_offset,0),0),100000);
$function$;
revoke all on function public.get_verified_tyres_uk_shop_filtered(integer,integer,integer,integer,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function public.get_verified_tyres_uk_shop_filtered(integer,integer,integer,integer,integer,text,text) to service_role;

CREATE OR REPLACE FUNCTION public.get_verified_tyres_uk_size_facets()
 RETURNS TABLE(width integer, profile integer, rim integer, listing_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with current_feed as(
  select snapshot_sha256,observed_at
  from public.awin_tyre_live_observations
  where advertiser_id='12715' and feed_id='93988'
   and observed_at>=now()-interval '2 hours'
   and observed_at<=now()+interval '2 minutes'
  order by observed_at desc limit 1
 ), eligible as (
 select f.merchant_product_id sku,
 case when pg_input_is_valid(m.tyre_size_candidate->>'width_mm','integer') then (m.tyre_size_candidate->>'width_mm')::integer end width,
 case when pg_input_is_valid(m.tyre_size_candidate->>'aspect_ratio','integer') then (m.tyre_size_candidate->>'aspect_ratio')::integer end profile,
 case when pg_input_is_valid(m.tyre_size_candidate->>'rim_inches','integer') then (m.tyre_size_candidate->>'rim_inches')::integer end rim
 from public.feed_import_records f
 cross join lateral jsonb_to_record(case when jsonb_typeof(f.metadata)='object' then f.metadata else '{}'::jsonb end) as m(tracking_link_verified text, source_image_rights_confirmed text, availability text, listing_kind text, verified_awin_deep_link text, tyre_size_conflict text, tyre_size_candidate jsonb)
 where f.metadata->>'live_feed_digest'=(select snapshot_sha256 from current_feed) and f.merchant_id='12715' and f.status='review' and f.reviewed_at is null
  and f.metadata->>'feed_id'='93988' and f.currency='GBP' and f.price>0
  and f.metadata->>'live_feed_verification'='exact_authenticated_feed_digest_rechecked'
  and m.tracking_link_verified='true'
  and m.source_image_rights_confirmed='true'
  and m.availability in ('in_stock','available','low_stock')
  and m.listing_kind='physical_product'
  and f.image_url ~ '^https://[^/]+/'
  and (
   (m.verified_awin_deep_link ~ '^https://(www[.])?awin1[.]com/pclick[.]php[?]'
    and m.verified_awin_deep_link ~ '([?]|&)m=12715(&|$)'
    and m.verified_awin_deep_link ~ '([?]|&)a=3135746(&|$)')
   or
   (m.verified_awin_deep_link ~ '^https://(www[.])?awin1[.]com/cread[.]php[?]'
    and m.verified_awin_deep_link ~ '([?]|&)awinmid=12715(&|$)'
    and m.verified_awin_deep_link ~ '([?]|&)awinaffid=3135746(&|$)')
  )
  and exists(select 1 from public.sources s where s.connector_key='awin'
   and s.status='active' and s.sync_enabled=true
   and s.credential_status='ready' and s.metadata->>'owner_attested_release_enabled'='true')
  and exists(select 1 from public.affiliate_programs a where a.provider='awin'
   and a.region='GB' and a.external_account_id='12715'
   and a.metadata->>'publication_approved'='true'
   and a.metadata->'owner_joined_accepted_attestation'->>'membership_status'='accepted')
  and (select count(*) from public.system_controls c where
   (c.control_key='source_ingestion' and c.enabled=true)
   or (c.control_key='global_emergency_stop' and c.enabled=false))=2
 and coalesce(m.tyre_size_conflict,'false')<>'true'
 and f.image_url ~ '^https://(static[.]tyres[.]net|images2[.]productserve[.]com)/'

 )
 select e.width,e.profile,e.rim,count(distinct e.sku) from eligible e
 where e.width between 125 and 385 and e.profile between 20 and 95 and e.rim between 10 and 26
 group by e.width,e.profile,e.rim order by e.width,e.profile,e.rim;
$function$;
revoke all on function public.get_verified_tyres_uk_size_facets() from public,anon,authenticated,service_role;
grant execute on function public.get_verified_tyres_uk_size_facets() to service_role;
