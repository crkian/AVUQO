-- Disposable synthetic database only. Exercise the actual replacement RPCs.
begin;
insert into public.awin_tyre_live_observations(advertiser_id,feed_id,snapshot_sha256,row_count,observed_at)
values ('12715','93988',repeat('d',64),1000,now()-interval '1 minute'),
       ('12715','93988',repeat('e',64),1000,now()-interval '3 minutes');

with base as (select jsonb_build_object(
 'feed_id','93988','live_feed_digest',repeat('d',64),
 'live_feed_verification','exact_authenticated_feed_digest_rechecked',
 'tracking_link_verified',true,'source_image_rights_confirmed',true,
 'availability','in_stock','listing_kind','physical_product',
 'verified_awin_deep_link','https://www.awin1.com/pclick.php?m=12715&a=3135746&p=synthetic',
 'supplied_image_gallery','[]'::jsonb,'tyre_size_candidate',jsonb_build_object('width_mm',205,'aspect_ratio',55,'rim_inches',16)
) metadata), cases(sku,brand,price,currency,image,extra) as (values
 ('test-a','Michelin',100,'GBP','https://static.tyres.net/test.png','{}'::jsonb),
 ('test-b','Continental',80,'GBP','https://static.tyres.net/test.png','{}'::jsonb),
 ('test-c','Other',80,'GBP','https://static.tyres.net/test.png','{"tyre_size_candidate":{"width_mm":"bad","aspect_ratio":55,"rim_inches":16}}'::jsonb),
 ('test-conflict','Other',80,'GBP','https://static.tyres.net/test.png','{"tyre_size_conflict":true}'::jsonb),
 ('test-stale','Other',80,'GBP','https://static.tyres.net/test.png',jsonb_build_object('live_feed_digest',repeat('e',64))),
 ('test-rights','Other',80,'GBP','https://static.tyres.net/test.png','{"source_image_rights_confirmed":false}'::jsonb),
 ('test-stock','Other',80,'GBP','https://static.tyres.net/test.png','{"availability":"out_of_stock"}'::jsonb),
 ('test-currency','Other',80,'EUR','https://static.tyres.net/test.png','{}'::jsonb),
 ('test-image','Other',80,'GBP','https://example.invalid/test.png','{}'::jsonb),
 ('test-link','Other',80,'GBP','https://static.tyres.net/test.png','{"verified_awin_deep_link":"https://www.awin1.com/pclick.php?m=12715&a=999&p=synthetic"}'::jsonb)
)
insert into public.feed_import_records(merchant_id,merchant_product_id,title,brand,price,currency,image_url,status,metadata)
select '12715',sku,sku,brand,price,currency,image,'review',base.metadata||extra from base cross join cases;
do $$ declare got text[]; begin
 select array_agg(sku) into got from public.get_verified_tyres_uk_shop_filtered(205,55,16,49,0,'','price-low');
 if got is distinct from array['test-b','test-a'] then raise exception 'Unexpected exact size/price/identity results: %',got; end if;
 select array_agg(sku) into got from public.get_verified_tyres_uk_shop_filtered(205,55,16,49,0,' michelin ','name');
 if got is distinct from array['test-a'] then raise exception 'Manufacturer filter changed'; end if;
 if (select count(*) from public.get_verified_tyres_uk_size_facets() where width=205 and profile=55 and rim=16 and listing_count=2)<>1 then raise exception 'Size count changed'; end if;
 if (select count(*) from public.get_verified_tyres_uk_brand_facets(205,55,16) where listing_count=1)<>2 then raise exception 'Manufacturer count changed'; end if;
 if exists(select 1 from public.get_verified_tyres_uk_shop_filtered(205,55,16,1,2,'','price-low')) then raise exception 'Pagination changed'; end if;
 update public.system_controls set enabled=true where control_key='global_emergency_stop';
 if exists(select 1 from public.get_verified_tyres_uk_shop_filtered()) or exists(select 1 from public.get_verified_tyres_uk_brand_facets()) or exists(select 1 from public.get_verified_tyres_uk_size_facets()) then raise exception 'Emergency stop bypass'; end if;
 update public.system_controls set enabled=false where control_key='global_emergency_stop';
 update public.awin_tyre_live_observations set observed_at=now()-interval '3 hours';
 if exists(select 1 from public.get_verified_tyres_uk_shop_filtered()) or exists(select 1 from public.get_verified_tyres_uk_brand_facets()) or exists(select 1 from public.get_verified_tyres_uk_size_facets()) then raise exception 'Stale digest bypass'; end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('get_verified_tyres_uk_shop_filtered','get_verified_tyres_uk_brand_facets','get_verified_tyres_uk_size_facets') and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or not has_function_privilege('service_role',p.oid,'execute'))) then raise exception 'Reader grants changed'; end if;
end $$;
rollback;
select 'TYRE_CURRENT_DIGEST_READ_SYNTHETIC_PASS' as result;
