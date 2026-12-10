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
-- Compare a lean, single-scope layout on the identical synthetic rows.
-- This is a layout experiment, not a production schema or writer.
create table compact_benchmark.lean_values(
 kind smallint not null, hash bytea not null check(octet_length(hash)=32),
 payload jsonb not null, primary key(kind,hash)
);
create table compact_benchmark.lean_rows(
 id text primary key, remainder jsonb not null, row_hash bytea not null,
 gallery bytea not null, classification bytea not null, description bytea not null, nested_raw bytea not null,
 gallery_kind smallint generated always as (1::smallint) stored,
 classification_kind smallint generated always as (2::smallint) stored,
 description_kind smallint generated always as (3::smallint) stored,
 raw_kind smallint generated always as (4::smallint) stored,
 foreign key(gallery_kind,gallery) references compact_benchmark.lean_values,
 foreign key(classification_kind,classification) references compact_benchmark.lean_values,
 foreign key(description_kind,description) references compact_benchmark.lean_values,
 foreign key(raw_kind,nested_raw) references compact_benchmark.lean_values
);
create function compact_benchmark.fingerprint(k smallint,p jsonb)
returns bytea language sql immutable strict set search_path=pg_catalog as $$
 select sha256(convert_to(jsonb_build_array('synthetic-fixed-scope',k,p)::text,'UTF8'))
$$;
insert into compact_benchmark.lean_values
select distinct v.kind,compact_benchmark.fingerprint(v.kind,v.payload),v.payload
from compact_benchmark.legacy_rows l cross join lateral (values
 (1::smallint,l.payload#>'{raw_data,permitted_image_gallery}'),
 (2::smallint,l.payload#>'{raw_data,catalogue_classification}'),
 (3::smallint,l.payload#>'{normalized_data,description}'),
 (4::smallint,l.payload#>'{normalized_data,raw}')
) v(kind,payload);
insert into compact_benchmark.lean_rows(id,remainder,row_hash,gallery,classification,description,nested_raw)
select id,payload#-'{raw_data,permitted_image_gallery}'#-'{raw_data,catalogue_classification}'#-'{normalized_data,description}'#-'{normalized_data,raw}',
 sha256(convert_to(payload::text,'UTF8')),
 compact_benchmark.fingerprint(1::smallint,payload#>'{raw_data,permitted_image_gallery}'),
 compact_benchmark.fingerprint(2::smallint,payload#>'{raw_data,catalogue_classification}'),
 compact_benchmark.fingerprint(3::smallint,payload#>'{normalized_data,description}'),
 compact_benchmark.fingerprint(4::smallint,payload#>'{normalized_data,raw}')
from compact_benchmark.legacy_rows;
do $$
declare n bigint; bad bigint;
begin
 with reconstructed as (
  select l.id,l.row_hash,
   jsonb_set(jsonb_set(jsonb_set(jsonb_set(l.remainder,'{raw_data,permitted_image_gallery}',g.payload),'{raw_data,catalogue_classification}',c.payload),'{normalized_data,description}',d.payload),'{normalized_data,raw}',r.payload) payload
  from compact_benchmark.lean_rows l
  join compact_benchmark.lean_values g on (g.kind,g.hash)=(l.gallery_kind,l.gallery)
  join compact_benchmark.lean_values c on (c.kind,c.hash)=(l.classification_kind,l.classification)
  join compact_benchmark.lean_values d on (d.kind,d.hash)=(l.description_kind,l.description)
  join compact_benchmark.lean_values r on (r.kind,r.hash)=(l.raw_kind,l.nested_raw)
 )
 select count(*),count(*) filter(where l.payload is distinct from x.payload or x.row_hash is distinct from sha256(convert_to(x.payload::text,'UTF8'))) into n,bad
 from compact_benchmark.legacy_rows l full join reconstructed x using(id);
 if n<>10000 or bad<>0 then raise exception 'lean reconstruction failed'; end if;
end $$;
analyze compact_benchmark.lean_rows;
analyze compact_benchmark.lean_values;
insert into compact_benchmark.results values('lean_fixed_scope',pg_total_relation_size('compact_benchmark.lean_rows')+pg_total_relation_size('compact_benchmark.lean_values'),10000);
select model,physical_bytes,records from compact_benchmark.results order by model;
select model,round(100.0*(1-physical_bytes::numeric/(select physical_bytes from compact_benchmark.results where model='legacy')),2) as physical_reduction_percent from compact_benchmark.results where model<>'legacy' order by model;

-- Measure the complete scoped candidate, including manifests and chunk journal.
-- The lean acceptance fixture has already installed the schema.
do $$
declare s bigint; b bigint; q integer:=0; batch jsonb; before_bytes bigint; after_bytes bigint; n bigint; bad bigint; cursor_id text:=null; page_count integer;
begin
 select coalesce(sum(pg_total_relation_size(c.oid)),0) into before_bytes from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='avuqo_lean_candidate' and c.relkind='r';
 insert into avuqo_lean_candidate.scopes(source_id,merchant,feed) values('bench-source','496','bench') returning id into s;
 b:=avuqo_lean_candidate.begin_snapshot(s,decode(repeat('9',64),'hex'),decode(repeat('8',64),'hex'),10000,'2026-01-01T00:00:00Z');
 for batch in select jsonb_agg(payload order by id) from (select *, (row_number() over(order by id)-1)/250 as chunk from compact_benchmark.legacy_rows) x group by chunk order by chunk loop
  perform avuqo_lean_candidate.append_chunk(s,b,q,batch);
  q:=q+1;
 end loop;
 if avuqo_lean_candidate.seal_snapshot(s,b)<>10000 then raise exception 'scoped benchmark seal failed'; end if;
 create temporary table lean_benchmark_recovered(id text primary key,payload jsonb not null) on commit drop;
 loop
  insert into lean_benchmark_recovered select z->>'id',z from avuqo_lean_candidate.restore_page(s,b,cursor_id,250) z;
  get diagnostics page_count=row_count;
  exit when page_count=0;
  select row_id into cursor_id from avuqo_lean_candidate.members where snapshot_id=b and (cursor_id is null or row_id>cursor_id) order by row_id offset page_count-1 limit 1;
 end loop;
 select count(*) into n from lean_benchmark_recovered;
 select count(*) into bad from compact_benchmark.legacy_rows l full join lean_benchmark_recovered r using(id) where l.payload is distinct from r.payload;
 if n<>10000 or bad<>0 then raise exception 'scoped lean benchmark reconstruction failed'; end if;
 select coalesce(sum(pg_total_relation_size(c.oid)),0) into after_bytes from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='avuqo_lean_candidate' and c.relkind='r';
 insert into compact_benchmark.results values('lean_transactional',after_bytes-before_bytes,10000);
end $$;
select model,physical_bytes,records from compact_benchmark.results order by model;
select model,round(100.0*(1-physical_bytes::numeric/(select physical_bytes from compact_benchmark.results where model='legacy')),2) as physical_reduction_percent from compact_benchmark.results where model<>'legacy' order by model;

-- A negative reduction is evidence, not a failed benchmark. Never grant retention.
rollback;
