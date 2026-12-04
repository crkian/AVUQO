-- Isolated synthetic native acceptance; never use production data.
do $$ begin
 if current_database()<>'avuqo_tyres_ci_synthetic' then raise exception 'Wrong database'; end if;
end $$;
begin;
-- Reuse the preceding journal fixture, temporarily augmenting its minimal schema.
alter table public.large_feed_import_sessions add column completed_at timestamptz, add column committed_count integer default 0;
create schema storage;
create table storage.objects(bucket_id text,name text);
create table public.feed_import_records(import_id uuid, merchant_id text, merchant_product_id text, awin_product_id text,title text,price numeric,currency text,brand text,category text,status text,reasons text[],image_url text,metadata jsonb);
create schema avuqo_compact_shadow;
revoke all on schema avuqo_compact_shadow from public,anon,authenticated,service_role;
-- Only external prerequisites are stubbed; actual versioned migration is exercised.
create function avuqo_compact_shadow.require_pneus_rights() returns void language plpgsql as $$begin return; end$$;
create function avuqo_compact_shadow.deny_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable' using errcode='23514'; end$$;
create function avuqo_compact_shadow.legacy_row(p_import uuid,p_sku text) returns jsonb language sql as $$
 select to_jsonb(f)-'import_id' from public.feed_import_records f where f.import_id=p_import and f.merchant_product_id=p_sku
$$;
-- The migration includes its own transaction; run it from the fixture after committing setup.
commit;
\ir ../../supabase/migrations/20261202174000_pneus_versioned_compact_archive.sql
begin;
do $test$
declare d text:=repeat('a',64); l public.awin_bulk_import_jobs%rowtype; g public.awin_bulk_import_jobs%rowtype; j public.awin_bulk_import_jobs%rowtype; payload jsonb;
begin
 select * into strict l from public.awin_bulk_import_jobs where snapshot_sha256=d and normalization_version='legacy';
 select * into strict g from public.awin_bulk_import_jobs where snapshot_sha256=d and normalization_version='gbp_v2';
 update public.feed_import_runs set status='private_review',total_count=1,review_count=1 where id=g.private_import_id;
 update public.awin_bulk_import_jobs set state='completed',committed_rows=1,next_sequence=1,completed_at=now() where id=g.id;
 update public.large_feed_import_sessions set completed_at=now(),committed_count=1 where import_id in (l.private_import_id,g.private_import_id);
 insert into storage.objects values('awin-bulk-private-snapshots',l.snapshot_object_key);
 foreach j in array array[l,g] loop
  insert into public.feed_import_records values(j.private_import_id,'15236','sku','synthetic','Synthetic tyre',89.99,case when j.normalization_version='legacy' then '' else 'GBP' end,null,null,case when j.normalization_version='legacy' then 'excluded' else 'review' end,array[]::text[],null,'{"feed_id":"26513","release_approved":false,"tyre_fitment_verified":false,"source_image_rights_confirmed":false,"source_description_rights_confirmed":false}');
  perform avuqo_compact_shadow.begin_versioned_snapshot(j.id,d,j.normalization_version);
  payload:=avuqo_compact_shadow.legacy_row(j.private_import_id,'sku');
  begin
   perform avuqo_compact_shadow.append_versioned_rows(d,j.normalization_version,jsonb_build_array(payload||'{"currency":"EUR"}'));
   raise exception 'tampered row accepted';
  exception when check_violation then null; end;
  perform avuqo_compact_shadow.append_versioned_rows(d,j.normalization_version,jsonb_build_array(payload));
  perform avuqo_compact_shadow.seal_versioned_snapshot(d,j.normalization_version);
  begin
   update avuqo_compact_shadow.versioned_snapshots set sealed_at=null where digest=d and normalization_version=j.normalization_version;
   raise exception 'unseal accepted';
  exception when check_violation then null; end;
 end loop;
 if (select count(*) from avuqo_compact_shadow.versioned_snapshots where digest=d and sealed_at is not null)<>2 then raise exception 'Two versions not independently sealed'; end if;
 if (select count(distinct avuqo_compact_shadow.restore_versioned_row(row_hash,sku)->>'currency') from avuqo_compact_shadow.versioned_memberships where digest=d)<>2 then raise exception 'Version parity lost'; end if;
 if (select count(*) from avuqo_compact_shadow.versioned_row_payloads)<>2 then raise exception 'Expected two payloads'; end if;
 payload:=avuqo_compact_shadow.legacy_row(g.private_import_id,'sku');
 if avuqo_compact_shadow.pool_versioned_row(payload) is distinct from avuqo_compact_shadow.pool_versioned_row(payload||'{"merchant_product_id":"other-sku"}') then raise exception 'Payload reuse failed'; end if;
 if (select count(*) from avuqo_compact_shadow.versioned_row_payloads)<>2 then raise exception 'Duplicate payload'; end if;
 if has_function_privilege('service_role','avuqo_compact_shadow.begin_versioned_snapshot(uuid,text,text)','execute') then raise exception 'Unexpected API grant'; end if;
end $test$;
set constraints all immediate;
rollback;
drop schema avuqo_compact_shadow cascade;
drop schema storage cascade;
drop table public.feed_import_records;
alter table public.large_feed_import_sessions drop column completed_at,drop column committed_count;
