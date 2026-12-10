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
\ir ../../docs/sql/pneus_compact_first_writer_candidate.sql
begin;
do $compact$
declare d text:=repeat('f',64); t timestamptz:=now(); row1 jsonb; row2 jsonb;
begin
 insert into storage.objects values('awin-bulk-private-snapshots','pneus-online/15236/26513/'||d||'.csv.gz');
 row1:='{"merchant_id":"15236","merchant_product_id":"a","title":"Synthetic tyre","price":89.99,"currency":"GBP","status":"review","metadata":{"feed_id":"26513","release_approved":false,"tyre_fitment_verified":false,"source_image_rights_confirmed":false,"source_description_rights_confirmed":false,"source_currency_explicit":true}}';
 row2:=row1||'{"merchant_product_id":"b"}';
 if not avuqo_compact_shadow.begin_compact_first(d,'gbp_v2',2,0,t) then raise exception 'first manifest not created'; end if;
 begin
  perform avuqo_compact_shadow.seal_compact_first(d,'gbp_v2');
  raise exception 'incomplete seal accepted';
 exception when check_violation then null; end;
 begin
  perform avuqo_compact_shadow.append_compact_first(d,'gbp_v2',jsonb_build_array(row1||'{"currency":"EUR"}'));
  raise exception 'invalid currency admitted';
 exception when check_violation then null; end;
 perform avuqo_compact_shadow.append_compact_first(d,'gbp_v2',jsonb_build_array(row1,row2));
 if avuqo_compact_shadow.seal_compact_first(d,'gbp_v2')<>2 then raise exception 'incorrect seal'; end if;
 if avuqo_compact_shadow.begin_compact_first(d,'gbp_v2',2,0,t) then raise exception 'sealed retry not reused'; end if;
 if (select count(distinct row_hash) from avuqo_compact_shadow.compact_first_memberships where digest=d)<>1 then raise exception 'payload not shared'; end if;
 if (select avuqo_compact_shadow.restore_versioned_row(row_hash,sku) from avuqo_compact_shadow.compact_first_memberships where digest=d and sku='b') is distinct from row2 then raise exception 'restore mismatch'; end if;
 if exists(select 1 from public.feed_import_records) then raise exception 'unexpected full staging rows'; end if;
 if has_function_privilege('service_role','avuqo_compact_shadow.begin_compact_first(text,text,integer,integer,timestamptz)','execute') or has_function_privilege('anon','avuqo_compact_shadow.append_compact_first(text,text,jsonb)','execute') then raise exception 'unexpected writer grants'; end if;
 begin
  perform avuqo_compact_shadow.append_compact_first(d,'gbp_v2',jsonb_build_array(row1));
  raise exception 'sealed append accepted';
 exception when check_violation then null; end;
end $compact$;
set constraints all immediate;
rollback;
-- Unsealed transaction must fail before any durable data is committed.
begin;
do $unsealed$
declare d text:=repeat('f',64);
begin
 insert into storage.objects values('awin-bulk-private-snapshots','pneus-online/15236/26513/'||d||'.csv.gz');
 begin
  perform avuqo_compact_shadow.begin_compact_first(d,'gbp_v2',1,0,now());
  set constraints all immediate;
  raise exception 'unsealed transaction accepted';
 exception when check_violation then null; end;
 if exists(select 1 from avuqo_compact_shadow.compact_first_snapshots) then raise exception 'failed write not rolled back'; end if;
end $unsealed$;
rollback;
\ir ../../docs/sql/pneus_compact_first_resume_candidate.sql
-- Separate commits simulate an interrupted worker with durable progress.
begin;
insert into storage.objects values('awin-bulk-private-snapshots','pneus-online/15236/26513/'||repeat('c',64)||'.csv.gz');
select avuqo_compact_shadow.begin_compact_first(repeat('c',64),'gbp_v2',2,0,'2026-11-25T12:46:00Z');
select avuqo_compact_shadow.append_compact_first_chunk(repeat('c',64),'gbp_v2',0,'[{"merchant_id":"15236","merchant_product_id":"a","title":"Synthetic tyre","price":89.99,"currency":"GBP","status":"review","metadata":{"feed_id":"26513","release_approved":false,"tyre_fitment_verified":false,"source_image_rights_confirmed":false,"source_description_rights_confirmed":false,"source_currency_explicit":true}}]');
commit;
begin;
do $resume$
declare d text:=repeat('c',64); a jsonb; b jsonb; checkpoint jsonb; receipt jsonb;
begin
 checkpoint:=avuqo_compact_shadow.compact_first_checkpoint(d,'gbp_v2');
 if checkpoint->>'next_sequence' is distinct from '1' or checkpoint->>'committed_rows' is distinct from '1' or checkpoint->>'sealed' is distinct from 'false' then raise exception 'durable checkpoint lost'; end if;
 if exists(select 1 from avuqo_compact_shadow.read_sealed_compact_first(d,'gbp_v2')) then raise exception 'unsealed records exposed'; end if;
 if avuqo_compact_shadow.begin_compact_first(d,'gbp_v2',2,0,'2026-11-25T12:46:00Z') then raise exception 'resume created duplicate'; end if;
 a:=avuqo_compact_shadow.restore_versioned_row((select row_hash from avuqo_compact_shadow.compact_first_memberships where digest=d and sku='a'),'a');
 b:=a||'{"merchant_product_id":"b"}';
 receipt:=avuqo_compact_shadow.append_compact_first_chunk(d,'gbp_v2',0,jsonb_build_array(a));
 if receipt->>'reused' is distinct from 'true' then raise exception 'retry not idempotent'; end if;
 begin
  perform avuqo_compact_shadow.append_compact_first_chunk(d,'gbp_v2',0,jsonb_build_array(b));
  raise exception 'changed retry accepted';
 exception when check_violation then null; end;
 begin
  perform avuqo_compact_shadow.append_compact_first_chunk(d,'gbp_v2',2,jsonb_build_array(b));
  raise exception 'sequence gap accepted';
 exception when check_violation then null; end;
 begin
  perform avuqo_compact_shadow.append_compact_first(d,'gbp_v2',jsonb_build_array(b));
  perform avuqo_compact_shadow.seal_compact_first(d,'gbp_v2');
  raise exception 'unreceipted seal accepted';
 exception when check_violation then null; end;
 perform avuqo_compact_shadow.append_compact_first_chunk(d,'gbp_v2',1,jsonb_build_array(b));
 if avuqo_compact_shadow.seal_compact_first(d,'gbp_v2')<>2 then raise exception 'resume seal failed'; end if;
 if (select count(*) from avuqo_compact_shadow.read_sealed_compact_first(d,'gbp_v2'))<>2 or (select payload from avuqo_compact_shadow.read_sealed_compact_first(d,'gbp_v2','a',1)) is distinct from b then raise exception 'sealed read failed'; end if;
 if has_function_privilege('service_role','avuqo_compact_shadow.append_compact_first_chunk(text,text,integer,jsonb)','execute') then raise exception 'unexpected resume grants'; end if;
end $resume$;
commit;
\ir ../../docs/sql/pneus_compact_service_transport_candidate.sql
begin;
insert into storage.objects values('awin-bulk-private-snapshots','pneus-online/15236/26513/'||repeat('b',64)||'.csv.gz');
do $acl$
begin
 if has_function_privilege('anon','public.pneus_compact_private_write(text,text,text,jsonb,integer,integer,integer,timestamptz)','execute')
 or has_function_privilege('authenticated','public.pneus_compact_private_write(text,text,text,jsonb,integer,integer,integer,timestamptz)','execute')
 or has_table_privilege('service_role','avuqo_compact_shadow.compact_first_memberships','insert')
 or has_table_privilege('service_role','avuqo_compact_shadow.versioned_row_payloads','select')
 or has_function_privilege('service_role','avuqo_compact_shadow.append_compact_first_chunk(text,text,integer,jsonb)','execute')
 then raise exception 'compact transport excessive privileges'; end if;
end $acl$;
set local role service_role;
do $transport$
declare d text:=repeat('b',64); row1 jsonb:='{"merchant_id":"15236","merchant_product_id":"a","title":"Synthetic tyre","price":89.99,"currency":"GBP","status":"review","metadata":{"feed_id":"26513","release_approved":false,"tyre_fitment_verified":false,"source_image_rights_confirmed":false,"source_description_rights_confirmed":false,"source_currency_explicit":true}}'; cp jsonb;
begin
 if public.pneus_compact_private_write('begin',d,'gbp_v2',p_expected_rows=>1,p_expected_excluded=>0,p_observed=>'2026-11-25T12:46:00Z') is distinct from 'true'::jsonb then raise exception 'transport begin failed'; end if;
 cp:=public.pneus_compact_private_write('checkpoint',d,'gbp_v2');
 if cp->>'committed_rows' is distinct from '0' then raise exception 'transport initial checkpoint'; end if;
 if public.pneus_compact_private_write('append',d,'gbp_v2',jsonb_build_array(row1),0)->>'reused' is distinct from 'false' then raise exception 'transport append failed'; end if;
 if public.pneus_compact_private_write('seal',d,'gbp_v2') is distinct from '1'::jsonb or public.pneus_compact_private_write('seal',d,'gbp_v2') is distinct from '1'::jsonb then raise exception 'transport seal retry failed'; end if;
 if public.pneus_compact_private_write('checkpoint',d,'gbp_v2')->>'sealed' is distinct from 'true' then raise exception 'transport final checkpoint'; end if;
 begin
  perform public.pneus_compact_private_write('delete',d,'gbp_v2');
  raise exception 'unexpected operation permitted';
 exception when check_violation then null; end;
 begin
  perform public.pneus_compact_private_write('checkpoint',d,'gbp_v2',p_sequence=>0);
  raise exception 'unexpected argument permitted';
 exception when check_violation then null; end;
end $transport$;
reset role;
rollback;
\ir ../../docs/sql/pneus_compact_capture_discovery_candidate.sql
\ir ../../docs/sql/pneus_compact_capture_registration_candidate.sql
begin;
insert into storage.objects values
 ('awin-bulk-private-snapshots','pneus-online/15236/26513/'||repeat('e',64)||'.csv.gz'),
 ('awin-bulk-private-snapshots','pneus-online/15236/26513/'||repeat('f',64)||'.csv.gz');
do $capture_acl$
begin
 if has_function_privilege('anon','public.register_pneus_compact_capture(text,integer,integer)','execute')
 or has_function_privilege('authenticated','public.next_pneus_compact_capture()','execute')
 or has_table_privilege('service_role','avuqo_compact_shadow.compact_first_snapshots','insert')
 then raise exception 'capture privilege leakage'; end if;
end $capture_acl$;
set local role service_role;
do $capture$
declare d text:=repeat('e',64); a jsonb; b jsonb; row1 jsonb:='{"merchant_id":"15236","merchant_product_id":"capture-a","title":"Synthetic tyre","price":89.99,"currency":"GBP","status":"review","metadata":{"feed_id":"26513","release_approved":false,"tyre_fitment_verified":false,"source_image_rights_confirmed":false,"source_description_rights_confirmed":false,"source_currency_explicit":true}}';
begin
 if public.next_pneus_compact_capture() is not null then raise exception 'unexpected pending manifest'; end if;
 a:=public.register_pneus_compact_capture(d,1,0);
 b:=public.register_pneus_compact_capture(d,1,0);
 if a->>'reused' is distinct from 'false' or b->>'reused' is distinct from 'true'
 or a->>'created_at' is distinct from b->>'created_at' or a->>'snapshot_sha256' is distinct from d
 then raise exception 'registration retry lost identity'; end if;
 if public.next_pneus_compact_capture()->>'snapshot_sha256' is distinct from d then raise exception 'recovery discovery failed'; end if;
 begin
  perform public.register_pneus_compact_capture(d,2,0);
  raise exception 'conflicting manifest accepted';
 exception when check_violation then null; end;
 begin
  perform public.register_pneus_compact_capture(repeat('f',64),1,0);
  raise exception 'second pending manifest accepted';
 exception when check_violation then null; end;
 begin
  perform public.register_pneus_compact_capture(repeat('9',64),1,0);
  raise exception 'missing archive accepted';
 exception when check_violation then null; end;
 if public.pneus_compact_private_write('begin',d,'gbp_v2',p_expected_rows=>1,p_expected_excluded=>0,p_observed=>(a->>'created_at')::timestamptz) is distinct from 'false'::jsonb then raise exception 'registered manifest not resumable'; end if;
 perform public.pneus_compact_private_write('append',d,'gbp_v2',jsonb_build_array(row1),0);
 if public.pneus_compact_private_write('seal',d,'gbp_v2') is distinct from '1'::jsonb then raise exception 'registered capture seal failed'; end if;
 if public.next_pneus_compact_capture() is not null then raise exception 'sealed capture rediscovered'; end if;
 if public.register_pneus_compact_capture(d,1,0)->>'sealed' is distinct from 'true' then raise exception 'sealed retry not reused'; end if;
end $capture$;
reset role;
do $capture_no_legacy$
begin
 if exists(select 1 from public.feed_import_records) then raise exception 'unexpected legacy staging rows'; end if;
end $capture_no_legacy$;
rollback;
-- Exercise the service-only catalogue reader against the durable sealed c snapshot.
create table storage.buckets(id text primary key,public boolean not null);
insert into storage.buckets values('awin-bulk-private-snapshots',false);
\ir ../../docs/sql/pneus_compact_private_reader_candidate.sql
begin;
do $reader_acl$
begin
 if has_function_privilege('anon','public.pneus_compact_private_read(text,text,text,integer)','execute')
 or has_function_privilege('authenticated','public.pneus_compact_private_read(text,text,text,integer)','execute')
 or has_function_privilege('anon','avuqo_compact_shadow.service_compact_read(text,text,text,integer)','execute')
 or has_function_privilege('authenticated','avuqo_compact_shadow.service_compact_read(text,text,text,integer)','execute')
 or not has_function_privilege('service_role','public.pneus_compact_private_read(text,text,text,integer)','execute')
 or has_table_privilege('service_role','avuqo_compact_shadow.versioned_row_payloads','select')
 then raise exception 'reader privilege mismatch'; end if;
end $reader_acl$;
insert into storage.objects values('awin-bulk-private-snapshots','pneus-online/15236/26513/'||repeat('e',64)||'.csv.gz');
select avuqo_compact_shadow.begin_compact_first(repeat('e',64),'gbp_v2',1,0,now());
set local role service_role;
do $reader$
declare d text:=repeat('c',64); a jsonb; b jsonb;
begin
 select payload into strict a from public.pneus_compact_private_read(d,'gbp_v2','',1);
 select payload into strict b from public.pneus_compact_private_read(d,'gbp_v2','a',1);
 if a->>'merchant_product_id' is distinct from 'a' or b->>'merchant_product_id' is distinct from 'b'
 or (a-'merchant_product_id') is distinct from (b-'merchant_product_id')
 or a->>'price' is distinct from '89.99'
 or exists(select 1 from public.pneus_compact_private_read(d,'gbp_v2','b',1))
 then raise exception 'reader pagination or exact reconstruction failed'; end if;
 begin
  perform public.pneus_compact_private_read(d,'legacy');
  raise exception 'legacy version accepted';
 exception when check_violation then null; end;
 begin
  perform public.pneus_compact_private_read(d,'gbp_v2','',251);
  raise exception 'unbounded page accepted';
 exception when check_violation then null; end;
 begin
  perform public.pneus_compact_private_read(repeat('e',64),'gbp_v2');
  raise exception 'unsealed snapshot accepted';
 exception when check_violation then null; end;
end $reader$;
reset role;
update storage.buckets set public=true;
set local role service_role;
do $public_bucket$
begin
 begin
  perform public.pneus_compact_private_read(repeat('c',64),'gbp_v2');
  raise exception 'public bucket accepted';
 exception when check_violation then null; end;
end $public_bucket$;
reset role;
rollback;
begin;
delete from storage.objects where name='pneus-online/15236/26513/'||repeat('c',64)||'.csv.gz';
set local role service_role;
do $missing_archive$
begin
 begin
  perform public.pneus_compact_private_read(repeat('c',64),'gbp_v2');
  raise exception 'missing archive accepted';
 exception when check_violation then null; end;
end $missing_archive$;
reset role;
rollback;
-- Checkpoint primitives are deliberately DBA-only pending catalogue coupling.
\ir ../../docs/sql/pneus_compact_conversion_checkpoint_candidate.sql
begin;
do $conversion_checkpoint$
declare d text:=repeat('c',64); c jsonb; a jsonb;
begin
 if has_table_privilege('service_role','avuqo_compact_shadow.conversion_checkpoints','update')
 or has_function_privilege('service_role','avuqo_compact_shadow.advance_conversion_checkpoint(text,text,integer,text,integer,text[])','execute')
 or has_function_privilege('authenticated','avuqo_compact_shadow.lock_conversion_checkpoint(text,text)','execute')
 or has_function_privilege('anon','avuqo_compact_shadow.lock_conversion_checkpoint(text,text)','execute')
 then raise exception 'checkpoint access leakage'; end if;
 c:=avuqo_compact_shadow.lock_conversion_checkpoint(d,'gbp_v2');
 if c->>'processed' is distinct from '0' or c->>'after' is distinct from '' then raise exception 'initial checkpoint mismatch'; end if;
 begin
  perform avuqo_compact_shadow.advance_conversion_checkpoint(d,'gbp_v2',0,'',0,array['b']);
  raise exception 'skipped SKU accepted';
 exception when check_violation then null; end;
 begin
  perform avuqo_compact_shadow.advance_conversion_checkpoint(d,'gbp_v2',0,'',0,array['a']);
  raise exception 'synthetic catalogue transaction failure' using errcode='23514';
 exception when check_violation then null; end;
 if avuqo_compact_shadow.lock_conversion_checkpoint(d,'gbp_v2') is distinct from c then raise exception 'rollback lost checkpoint'; end if;
 a:=avuqo_compact_shadow.advance_conversion_checkpoint(d,'gbp_v2',0,'',0,array['a']);
 if a->>'status' is distinct from 'committed' or a->>'after' is distinct from 'a' then raise exception 'first advance failed'; end if;
 a:=avuqo_compact_shadow.advance_conversion_checkpoint(d,'gbp_v2',0,'',0,array['a']);
 if a->>'status' is distinct from 'conflict' then raise exception 'stale revision accepted'; end if;
 a:=avuqo_compact_shadow.advance_conversion_checkpoint(d,'gbp_v2',1,'a',1,array['b']);
 if a->>'processed' is distinct from '2' or a->>'revision' is distinct from '2' then raise exception 'terminal advance failed'; end if;
 if avuqo_compact_shadow.lock_conversion_checkpoint(d,'gbp_v2')->>'complete' is distinct from 'true' then raise exception 'completion lost'; end if;
 begin
  perform avuqo_compact_shadow.advance_conversion_checkpoint(d,'gbp_v2',2,'b',2,array['b']);
  raise exception 'completed checkpoint advanced';
 exception when check_violation then null; end;
end $conversion_checkpoint$;
rollback;
\echo PNEUS_COMPACT_CONVERSION_CHECKPOINT_PASS
\ir ../../docs/sql/pneus_compact_private_conversion_receipts_candidate.sql
begin;
do $conversion_receipts$
declare d text:=repeat('c',64); a jsonb; b jsonb; result jsonb; cp jsonb;
begin
 if has_table_privilege('service_role','avuqo_compact_shadow.conversion_page_receipts','insert')
 or has_function_privilege('service_role','avuqo_compact_shadow.commit_private_conversion_page(text,text,integer,text,integer,jsonb)','execute')
 or has_function_privilege('anon','avuqo_compact_shadow.commit_private_conversion_page(text,text,integer,text,integer,jsonb)','execute')
 or has_function_privilege('authenticated','avuqo_compact_shadow.commit_private_conversion_page(text,text,integer,text,integer,jsonb)','execute')
 then raise exception 'receipt privilege leakage'; end if;
 a:=jsonb_build_object('digest',d,'version','gbp_v2','sku','a','disposition','private_candidate','reasons','[]'::jsonb,'publication_approved',false);
 b:=a||'{"sku":"b","disposition":"held","reasons":["fresh_observation_required"]}'::jsonb;
 cp:=avuqo_compact_shadow.lock_conversion_checkpoint(d,'gbp_v2');
 begin
  perform avuqo_compact_shadow.commit_private_conversion_page(d,'gbp_v2',0,'',0,jsonb_build_array(b));
  raise exception 'skipped receipt accepted';
 exception when check_violation then null; end;
 begin
  perform avuqo_compact_shadow.commit_private_conversion_page(d,'gbp_v2',0,'',0,jsonb_build_array(a||'{"publication_approved":true}'));
  raise exception 'public approval accepted';
 exception when check_violation then null; end;
 begin
  perform avuqo_compact_shadow.commit_private_conversion_page(d,'gbp_v2',0,'',0,jsonb_build_array(a));
  raise exception 'synthetic downstream failure' using errcode='23514';
 exception when check_violation then null; end;
 if exists(select 1 from avuqo_compact_shadow.conversion_page_receipts) or avuqo_compact_shadow.lock_conversion_checkpoint(d,'gbp_v2') is distinct from cp then raise exception 'receipt rollback mismatch'; end if;
 result:=avuqo_compact_shadow.commit_private_conversion_page(d,'gbp_v2',0,'',0,jsonb_build_array(a));
 if result->>'status' is distinct from 'committed' or result->>'private_candidates' is distinct from '1' then raise exception 'first receipt failed'; end if;
 result:=avuqo_compact_shadow.commit_private_conversion_page(d,'gbp_v2',0,'',0,jsonb_build_array(a));
 if result->>'status' is distinct from 'conflict' then raise exception 'duplicate receipt accepted'; end if;
 result:=avuqo_compact_shadow.commit_private_conversion_page(d,'gbp_v2',1,'a',1,jsonb_build_array(b));
 if result->>'held' is distinct from '1' or result->>'processed' is distinct from '2' then raise exception 'terminal receipt mismatch'; end if;
 if (select sum(row_count) from avuqo_compact_shadow.conversion_page_receipts where digest=d) is distinct from 2::bigint
 or (select sum(held_count) from avuqo_compact_shadow.conversion_page_receipts where digest=d) is distinct from 1::bigint
 or avuqo_compact_shadow.lock_conversion_checkpoint(d,'gbp_v2')->>'complete' is distinct from 'true' then raise exception 'receipt count mismatch'; end if;
 begin
  update avuqo_compact_shadow.conversion_page_receipts set held_count=0 where digest=d;
  raise exception 'mutable receipt accepted';
 exception when check_violation then null; end;
 if exists(select 1 from public.feed_import_records) then raise exception 'legacy rows created'; end if;
end $conversion_receipts$;
rollback;
\echo PNEUS_COMPACT_CONVERSION_RECEIPTS_PASS
\ir ../../docs/sql/pneus_compact_private_assessment_transport_candidate.sql
begin;
do $assessment_acl$
begin
 if has_function_privilege('anon','public.next_pneus_private_assessment()','execute')
 or has_function_privilege('authenticated','public.commit_pneus_private_assessment(text,text,integer,text,integer,jsonb)','execute')
 or has_function_privilege('authenticated','avuqo_compact_shadow.service_next_private_assessment()','execute')
 or has_function_privilege('service_role','avuqo_compact_shadow.commit_private_conversion_page(text,text,integer,text,integer,jsonb)','execute')
 or has_table_privilege('service_role','avuqo_compact_shadow.conversion_page_receipts','select')
 or not has_function_privilege('service_role','public.next_pneus_private_assessment()','execute')
 then raise exception 'assessment transport privilege mismatch'; end if;
end $assessment_acl$;
set local role service_role;
do $assessment_transport$
declare d text:=repeat('c',64); w jsonb; a jsonb; b jsonb; result jsonb;
begin
 w:=public.next_pneus_private_assessment();
 if w->'manifest'->>'digest' is distinct from d or w->'manifest'->>'expected_rows' is distinct from '2'
 or w->'checkpoint'->>'revision' is distinct from '0' then raise exception 'assessment discovery mismatch'; end if;
 a:=jsonb_build_object('digest',d,'version','gbp_v2','sku','a','disposition','held','reasons',jsonb_build_array('fresh_observation_required'),'publication_approved',false);
 b:=a||'{"sku":"b"}'::jsonb;
 if not exists(select 1 from public.pneus_compact_private_read(d,'gbp_v2','',1) where sku='a') then raise exception 'assessment source read mismatch'; end if;
 result:=public.commit_pneus_private_assessment(d,'gbp_v2',0,'',0,jsonb_build_array(a));
 if result->>'status' is distinct from 'committed' or result->>'held' is distinct from '1' then raise exception 'assessment commit mismatch'; end if;
 w:=public.next_pneus_private_assessment();
 if w->'checkpoint'->>'after' is distinct from 'a' or w->'checkpoint'->>'revision' is distinct from '1' then raise exception 'assessment resume mismatch'; end if;
 result:=public.commit_pneus_private_assessment(d,'gbp_v2',0,'',0,jsonb_build_array(a));
 if result->>'status' is distinct from 'conflict' then raise exception 'assessment stale revision accepted'; end if;
 result:=public.commit_pneus_private_assessment(d,'gbp_v2',1,'a',1,jsonb_build_array(b));
 if result->>'processed' is distinct from '2' then raise exception 'assessment completion mismatch'; end if;
 if public.next_pneus_private_assessment()->'manifest'->>'digest' = d then raise exception 'completed assessment rediscovered'; end if;
end $assessment_transport$;
reset role;
do $assessment_durable$
begin
 if (select sum(row_count) from avuqo_compact_shadow.conversion_page_receipts where digest=repeat('c',64)) is distinct from 2::bigint
 or exists(select 1 from public.feed_import_records) then raise exception 'assessment durable outcome mismatch'; end if;
end $assessment_durable$;
rollback;
\echo PNEUS_COMPACT_PRIVATE_ASSESSMENT_TRANSPORT_PASS
drop function public.next_pneus_private_assessment();
drop function public.commit_pneus_private_assessment(text,text,integer,text,integer,jsonb);
drop function public.pneus_compact_private_read(text,text,text,integer);
drop table storage.buckets;
\echo PNEUS_COMPACT_PRIVATE_READER_PASS
drop function public.next_pneus_compact_capture();
drop function public.register_pneus_compact_capture(text,integer,integer);
drop function public.pneus_compact_private_write(text,text,text,jsonb,integer,integer,integer,timestamptz);
-- Isolated journal contract fixture; do not replace an existing journal.
create table public.awin_private_cron_attempts (id integer primary key,job_key text not null);
insert into public.awin_private_cron_attempts values(1,'catalogue_conversion'),(2,'pneus_private_import');
\ir ../../docs/sql/pneus_private_assessment_audit_candidate.sql
begin;
do $assessment_audit$
declare good jsonb:='{"status":"advanced","processed":2,"held":1,"private_candidates":1,"no_direct_publication":true}'; bad jsonb;
begin
 update public.awin_private_cron_attempts set pneus_private_assessment=good where id=1;
 foreach bad in array array[
 good||'{"processed":3}'::jsonb,
 good||'{"processed":251,"held":250}'::jsonb,
 good||'{"status":"conflict"}'::jsonb,
 good||'{"status":"no_private_assessment_work"}'::jsonb,
 good||'{"processed":0,"held":0,"private_candidates":0}'::jsonb,
 good||'{"processed":"2"}'::jsonb,
 good||'{"processed":1.5}'::jsonb,
 good||'{"processed":null}'::jsonb,
 good||'{"no_direct_publication":false}'::jsonb,
 good||'{"raw_product":"forbidden"}'::jsonb,
 good-'held',
 '{"status":"private_assessment_failed","message":"forbidden"}'::jsonb,
 '{"status":"unknown"}'::jsonb
 ] loop
  begin
   update public.awin_private_cron_attempts set pneus_private_assessment=bad where id=1;
   raise exception 'invalid audit accepted: %',bad;
  exception when check_violation then null; end;
 end loop;
 begin
  update public.awin_private_cron_attempts set pneus_private_assessment=good where id=2;
  raise exception 'wrong job audit accepted';
 exception when check_violation then null; end;
 update public.awin_private_cron_attempts set pneus_private_assessment='{"status":"private_assessment_failed"}' where id=1;
 update public.awin_private_cron_attempts set pneus_private_assessment='{"status":"conflict","processed":0,"held":0,"private_candidates":0,"no_direct_publication":true}' where id=1;
 update public.awin_private_cron_attempts set pneus_private_assessment=null where id=1;
end $assessment_audit$;
rollback;
drop table public.awin_private_cron_attempts;
\echo PNEUS_PRIVATE_ASSESSMENT_AUDIT_PASS
-- Cleanup follows the two-session compact concurrency test.
