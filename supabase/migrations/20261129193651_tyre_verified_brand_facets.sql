create or replace function public.get_verified_tyres_uk_brand_facets(p_width integer default null,p_profile integer default null,p_rim integer default null) returns table(brand text,listing_count bigint) language sql stable security definer set search_path to '' as $function$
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
 join current_feed on current_feed.snapshot_sha256=f.metadata->>'live_feed_digest'
 where f.merchant_id='12715' and f.status='review' and f.reviewed_at is null
  and f.metadata->>'feed_id'='93988' and f.currency='GBP' and f.price>0
  and f.metadata->>'live_feed_verification'='exact_authenticated_feed_digest_rechecked'
  and f.metadata->>'tracking_link_verified'='true'
  and f.metadata->>'source_image_rights_confirmed'='true'
  and f.metadata->>'availability' in ('in_stock','available','low_stock')
  and f.metadata->>'listing_kind'='physical_product'
  and f.image_url ~ '^https://(static[.]tyres[.]net|images2[.]productserve[.]com)/'
  and (
   (f.metadata->>'verified_awin_deep_link' ~ '^https://(www[.])?awin1[.]com/pclick[.]php[?]'
    and f.metadata->>'verified_awin_deep_link' ~ '([?]|&)m=12715(&|$)'
    and f.metadata->>'verified_awin_deep_link' ~ '([?]|&)a=3135746(&|$)')
   or
   (f.metadata->>'verified_awin_deep_link' ~ '^https://(www[.])?awin1[.]com/cread[.]php[?]'
    and f.metadata->>'verified_awin_deep_link' ~ '([?]|&)awinmid=12715(&|$)'
    and f.metadata->>'verified_awin_deep_link' ~ '([?]|&)awinaffid=3135746(&|$)')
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
  and ((p_width is null and p_profile is null and p_rim is null) or coalesce(f.metadata->>'tyre_size_conflict','false')<>'true')
  and (p_width is null or (case when pg_input_is_valid(f.metadata->'tyre_size_candidate'->>'width_mm','integer') then (f.metadata->'tyre_size_candidate'->>'width_mm')::integer end)=p_width)
  and (p_profile is null or (case when pg_input_is_valid(f.metadata->'tyre_size_candidate'->>'aspect_ratio','integer') then (f.metadata->'tyre_size_candidate'->>'aspect_ratio')::integer end)=p_profile)
  and (p_rim is null or (case when pg_input_is_valid(f.metadata->'tyre_size_candidate'->>'rim_inches','integer') then (f.metadata->'tyre_size_candidate'->>'rim_inches')::integer end)=p_rim)

 and nullif(btrim(f.brand),'') is not null and length(btrim(f.brand))<=80
 group by lower(btrim(f.brand)) order by lower(btrim(f.brand));
$function$;
revoke all on function public.get_verified_tyres_uk_brand_facets(integer,integer,integer) from public,anon,authenticated;
grant execute on function public.get_verified_tyres_uk_brand_facets(integer,integer,integer) to service_role;