\set ON_ERROR_STOP on
-- Disposable local database only, synthetic evidence, not supplier approval.
do $guard$
begin
 if current_database() <> 'avuqo_tyre_master_ci_synthetic' then raise exception 'Wrong fixture database'; end if;
end;
$guard$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
\ir ../../docs/tyres/sql/master-catalogue-storage-candidate.sql
begin;
do $test$
declare
 a uuid;
 b uuid;
begin
 a:=avuqo_tyre_master_private.link_reviewed_candidate('synthetic-exact-A',null,'12715','93988','sku-a',repeat('a',64));
 b:=avuqo_tyre_master_private.link_reviewed_candidate('synthetic-exact-A','04006381333931','15236','26513','sku-b',repeat('b',64));
 if a is null or a is distinct from b then raise exception 'Master reuse failed'; end if;
 if a is distinct from avuqo_tyre_master_private.link_reviewed_candidate('synthetic-exact-A','04006381333931','15236','26513','sku-b',repeat('b',64)) then raise exception 'Retry failed'; end if;
 if avuqo_tyre_master_private.link_reviewed_candidate('synthetic-exact-B','04006381333931','12715','93988','sku-c',repeat('c',64)) is not null then raise exception 'Barcode collision'; end if;
 if avuqo_tyre_master_private.link_reviewed_candidate('synthetic-exact-A','00036000291452','12715','93988','sku-c',repeat('c',64)) is not null then raise exception 'Conflicting GTIN'; end if;
 if avuqo_tyre_master_private.link_reviewed_candidate('synthetic-exact-B',null,'12715','93988','sku-a',repeat('c',64)) is not null then raise exception 'SKU collision'; end if;
 if avuqo_tyre_master_private.link_reviewed_candidate('synthetic-exact-A','04006381333932','12715','93988','sku-c',repeat('c',64)) is not null then raise exception 'Invalid checksum'; end if;
 if avuqo_tyre_master_private.link_reviewed_candidate('synthetic-exact-A',null,'15236','93988','sku-c',repeat('c',64)) is not null then raise exception 'Wrong feed'; end if;
 if avuqo_tyre_master_private.link_reviewed_candidate('synthetic-exact-A',null,'12715','93988','sku-c','invalid') is not null then raise exception 'Invalid digest'; end if;
 if (select count(*) from avuqo_tyre_master_private.masters)<>1 or (select count(*) from avuqo_tyre_master_private.supplier_products)<>2 or (select count(*) from avuqo_tyre_master_private.observations)<>2 then raise exception 'Unexpected persisted rows'; end if;
 if (select gtin from avuqo_tyre_master_private.masters where id=a) is distinct from '04006381333931' then raise exception 'GTIN enrichment failed'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'avuqo_tyre_master_private.link_reviewed_candidate(text,text,text,text,text,text)','EXECUTE') or has_table_privilege(r,'avuqo_tyre_master_private.masters','SELECT') or has_table_privilege(r,'avuqo_tyre_master_private.masters','INSERT')) then raise exception 'Unexpected application privilege'; end if;
end;
$test$;
rollback;
do $rollback$
begin
 if exists(select 1 from avuqo_tyre_master_private.masters) or exists(select 1 from avuqo_tyre_master_private.supplier_products) or exists(select 1 from avuqo_tyre_master_private.observations) then raise exception 'Rollback failed'; end if;
end;
$rollback$;
