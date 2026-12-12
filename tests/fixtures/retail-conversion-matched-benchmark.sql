-- Included inside the disposable fixture transaction, with identical data for both queries.
-- Measure warm, alternating execution order; no speedup claim or production estimate.
do $$ begin
 if current_database()<>'avuqo_conversion_ci_synthetic' then raise exception 'synthetic database required'; end if;
end $$;
savepoint conversion_benchmark;
-- Compare only the 12 pairs shared with production. The new Craft Buddy pair
-- 45747:109997 is exercised separately in the full 13-pair acceptance fixture.
delete from public.feed_import_records where merchant_id='45747' and metadata->>'feed_id'='109997';
create unique index fixture_offer_identity_idx on public.offers(source_id,source_offer_id);
insert into public.feed_import_records
select f.import_id,f.merchant_id,'bench-'||g,
 jsonb_set(f.metadata,'{live_feed_verified_at}',to_jsonb(to_char((now()-case when g<=500 then interval '2 minutes' else interval '2 days' end) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
 ||jsonb_build_object('synthetic_detail',repeat(md5(f.merchant_id||':'||g),40)),
 f.status,f.currency,f.price,f.title,f.image_url
from public.feed_import_records f cross join generate_series(1,2500) g where f.merchant_id<>'12715';
-- Same SKUs across different feeds intentionally exercise identity deduplication.
-- Some already-current canonical rows must not consume conversion capacity.
insert into public.offers(source_id,source_offer_id,raw_data)
select distinct on (merchant_id,merchant_product_id)
 '00000000-0000-4000-8000-000000000001',merchant_id||':'||merchant_product_id,
 jsonb_build_object('live_feed_verified_at',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
from public.feed_import_records where merchant_id<>'12715' and merchant_product_id ~ '^bench-[0-9]+$'
 and split_part(merchant_product_id,'-',2)::int between 1 and 100
order by merchant_id,merchant_product_id;
analyze public.feed_import_records;
analyze public.offers;
analyze public.feed_import_runs;
analyze public.affiliate_programs;
create temporary table conversion_timings(variant text,slot integer,batch integer,elapsed_ms numeric);
do $bench$
declare n int; k int; cap int; t timestamptz; a jsonb; b jsonb; elapsed numeric;
begin
 -- Warm both implementations, then compare every slot and both supported batch sizes.
 perform * from public.fixture_baseline_conversion(0,20);
 perform * from public.next_awin_catalogue_conversion(0,20);
 for n in 0..1 loop
  for k in 0..7 loop
   cap:=case when n=0 then 20 else 50 end;
   if mod(k+n,2)=0 then
    t:=clock_timestamp();
    select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into a from public.fixture_baseline_conversion(k,cap) q;
    elapsed:=extract(epoch from clock_timestamp()-t)*1000;
    insert into conversion_timings values('baseline',k,cap,elapsed);
    t:=clock_timestamp();
    select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into b from public.next_awin_catalogue_conversion(k,cap) q;
    elapsed:=extract(epoch from clock_timestamp()-t)*1000;
    insert into conversion_timings values('candidate',k,cap,elapsed);
   else
    t:=clock_timestamp();
    select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into b from public.next_awin_catalogue_conversion(k,cap) q;
    elapsed:=extract(epoch from clock_timestamp()-t)*1000;
    insert into conversion_timings values('candidate',k,cap,elapsed);
    t:=clock_timestamp();
    select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into a from public.fixture_baseline_conversion(k,cap) q;
    elapsed:=extract(epoch from clock_timestamp()-t)*1000;
    insert into conversion_timings values('baseline',k,cap,elapsed);
   end if;
   -- Equal-timestamp same-SKU ties use the same import-ID tiebreaker in both.
   if a is distinct from b or a='[]'::jsonb then raise exception 'conversion benchmark result mismatch or empty result: slot %, limit %',k,cap; end if;
  end loop;
 end loop;
end $bench$;
select 'matched synthetic cohort' as measurement,count(*) as total_rows,
 count(*) filter(where metadata->>'live_feed_verified_at'>=to_char((now()-interval '15 minutes') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')) as fresh_rows
 from public.feed_import_records;
select variant,count(*) samples,round(avg(elapsed_ms),2) mean_ms,
 round(percentile_cont(0.5) within group(order by elapsed_ms)::numeric,2) median_ms,
 round(percentile_cont(0.95) within group(order by elapsed_ms)::numeric,2) p95_ms,
 round(max(elapsed_ms),2) max_ms from conversion_timings group by variant order by variant;
rollback to savepoint conversion_benchmark;
release savepoint conversion_benchmark;
