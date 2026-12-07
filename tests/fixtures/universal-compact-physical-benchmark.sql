\set ON_ERROR_STOP on
-- Synthetic only; never run against a hosted database.
do $$ begin
 if current_database()<>'avuqo_universal_ci_synthetic' then raise exception 'synthetic database required'; end if;
end $$;
begin;
create schema compact_benchmark;
create table compact_benchmark.legacy_rows(id text primary key, payload jsonb not null);
create table compact_benchmark.results(model text primary key, physical_bytes bigint, records integer);
-- Vary content entropy to avoid a trivially compressible repeated string.
-- 1000 products, each observed in 10 distinct runs.
insert into compact_benchmark.legacy_rows
select 'row-'||g||'-'||r, jsonb_build_object('id','row-'||g||'-'||r,'source_id','bench-source','run_id','run-'||r,'source_record_id','sku-'||g,'raw_data',jsonb_build_object('feed_id','bench','permitted_image_gallery',jsonb_build_array('https://example.invalid/'||g),'catalogue_classification',jsonb_build_object('category',g%12)),'normalized_data',jsonb_build_object('merchantExternalId','496','description',(select string_agg(md5(g::text||':'||i::text),'') from generate_series(1,80) i),'raw',jsonb_build_object('evidence',g,'run',r),'price',g%500+r),'status','processed')
from generate_series(1,1000) g cross join generate_series(1,10) r;
analyze compact_benchmark.legacy_rows;
insert into compact_benchmark.results values('legacy',pg_total_relation_size('compact_benchmark.legacy_rows'),10000);
-- Measure only the incremental footprint of the compact benchmark cohort.
do $$
declare s text:='awin:bench-source:496:bench'; d text:=repeat('9',64); q integer:=0; batch jsonb; before_bytes bigint; after_bytes bigint; n bigint; mismatches bigint;
begin
 select sum(pg_total_relation_size(c.oid)) into before_bytes from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='avuqo_universal_compact_candidate' and c.relkind='r';
 perform avuqo_universal_compact_candidate.begin_snapshot(s,'nested-ingestion-v1',d,repeat('8',64),10000,'2026-01-01T00:00:00Z');
 for batch in select jsonb_agg(payload order by id) from (select *, (row_number() over(order by id)-1)/250 as chunk from compact_benchmark.legacy_rows) x group by chunk order by chunk loop
  perform avuqo_universal_compact_candidate.append_nested_chunk(s,d,q,batch);
  q:=q+1;
 end loop;
 perform avuqo_universal_compact_candidate.seal_snapshot(s,'nested-ingestion-v1',d);
 -- Every recovered row must match the original, not just a sample.
 create temporary table benchmark_recovered(id text primary key,payload jsonb not null) on commit drop;
 declare cursor_id jsonb:=null; last_id text; page_count integer;
 begin
  loop
   insert into benchmark_recovered select z->>'id',z from avuqo_universal_compact_candidate.restore_nested_page(s,d,cursor_id,250) z;
   get diagnostics page_count=row_count;
   exit when page_count=0;
   select identity into cursor_id from avuqo_universal_compact_candidate.members where scope=s and version='nested-ingestion-v1' and digest=d and (cursor_id is null or identity>cursor_id) order by identity offset page_count-1 limit 1;
  end loop;
 end;
 select count(*) into n from benchmark_recovered;
 select count(*) into mismatches from compact_benchmark.legacy_rows l full join benchmark_recovered r using(id) where l.payload is distinct from r.payload;
 if n<>10000 or mismatches<>0 then raise exception 'physical benchmark reconstruction failed'; end if;
 select sum(pg_total_relation_size(c.oid)) into after_bytes from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='avuqo_universal_compact_candidate' and c.relkind='r';
 insert into compact_benchmark.results values('compact_incremental',after_bytes-before_bytes,10000);
end $$;
select model,physical_bytes,records from compact_benchmark.results order by model;
select round(100.0*(1-(select physical_bytes from compact_benchmark.results where model='compact_incremental')::numeric/(select physical_bytes from compact_benchmark.results where model='legacy')),2) as modeled_physical_reduction_percent;
-- A negative reduction is evidence, not a failed benchmark. Never grant retention.
rollback;
