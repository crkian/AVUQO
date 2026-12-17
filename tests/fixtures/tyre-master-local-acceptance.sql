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

\ir ../../docs/tyres/sql/master-evidence-ledger-candidate.sql
begin;
do $ledger$
declare rid uuid; mid uuid;
begin
 if avuqo_tyre_master_private.link_approved_review(gen_random_uuid()) is not null then raise exception 'Unknown review admitted'; end if;
 begin
  insert into avuqo_tyre_master_private.technical_reviews(import_id,advertiser_id,feed_id,sku,digest,identity_key,evidence,reviewer_ref) values('missing','12715','93988','sku',repeat('a',64),'test','{}','synthetic');
  raise exception 'Missing source receipt admitted';
 exception when foreign_key_violation then null; end;
 insert into avuqo_tyre_master_private.source_receipts(import_id,advertiser_id,feed_id,sku,digest,source_record_ref,authenticated_at,completed_at) values('test-import','12715','93988','sku',repeat('a',64),'synthetic-record',now(),now());
 insert into avuqo_tyre_master_private.technical_reviews(import_id,advertiser_id,feed_id,sku,digest,identity_key,gtin,evidence,reviewer_ref) values('test-import','12715','93988','sku',repeat('a',64),'synthetic-reviewed','04006381333931','{}','synthetic-reviewer') returning review_id into rid;
 if avuqo_tyre_master_private.link_approved_review(rid) is not null then raise exception 'Unapproved review admitted'; end if;
 if exists(select 1 from avuqo_tyre_master_private.masters) then raise exception 'Unapproved review wrote master'; end if;
 update avuqo_tyre_master_private.technical_reviews set approved=true where review_id=rid;
 mid:=avuqo_tyre_master_private.link_approved_review(rid);
 if mid is null or mid is distinct from avuqo_tyre_master_private.link_approved_review(rid) then raise exception 'Approved review admission or retry failed'; end if;
 if (select count(*) from avuqo_tyre_master_private.observations where master_id=mid)<>1 then raise exception 'Review observation count mismatch'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'avuqo_tyre_master_private.link_approved_review(uuid)','EXECUTE') or has_table_privilege(r,'avuqo_tyre_master_private.technical_reviews','INSERT') or has_table_privilege(r,'avuqo_tyre_master_private.source_receipts','INSERT') or has_table_privilege(r,'avuqo_tyre_master_private.technical_reviews','UPDATE')) then raise exception 'Unexpected review admission privilege'; end if;
end;
$ledger$;
rollback;

-- Synthetic supplier boundaries: exercise actual admission SQL, not actual supplier authentication.
create schema avuqo_compact_shadow;
create table avuqo_compact_shadow.compact_first_snapshots(digest text,normalization_version text,sealed_at timestamptz,expected_rows integer,object_key text);
create table avuqo_compact_shadow.compact_first_memberships(digest text,normalization_version text,sku text,row_hash text);
create table public.awin_bulk_import_jobs(private_import_id uuid,snapshot_sha256 text,advertiser_id text,feed_id text,state text,completed_at timestamptz,validated_total integer,committed_rows integer);
create table public.awin_private_snapshot_validations(advertiser_id text,feed_id text,snapshot_sha256 text,object_key text,actual_rows integer,rights_verified boolean,ready_to_stage boolean,critical_issues integer,validated_at timestamptz);
create table avuqo_compact_shadow.fixture_payloads(hash text,sku text,payload jsonb,legacy jsonb);
create table avuqo_compact_shadow.fixture_rights(allowed boolean);
insert into avuqo_compact_shadow.fixture_rights values(true);
create function avuqo_compact_shadow.require_pneus_rights() returns void language plpgsql as $$ begin if not exists(select 1 from avuqo_compact_shadow.fixture_rights where allowed) then raise exception 'Synthetic rights revoked' using errcode='42501'; end if; end $$;
create function avuqo_compact_shadow.restore_versioned_row(h text,s text) returns jsonb language sql as $$ select payload from avuqo_compact_shadow.fixture_payloads where hash=h and sku=s $$;
create function avuqo_compact_shadow.legacy_row(i uuid,s text) returns jsonb language sql as $$ select legacy from avuqo_compact_shadow.fixture_payloads where sku=s $$;
\ir ../../docs/tyres/sql/master-pneus-receipt-admission-candidate.sql
begin;
do $receipt$
declare i uuid:='00000000-0000-4000-8000-000000000001'; d text:=repeat('d',64); h text:=repeat('a',64); f text; t timestamptz:=now();
begin
 f:=encode(sha256(convert_to(jsonb_build_array('avuqo-tyre-pneus-receipt-v1','15236','26513',i::text,d,'legacy','sku',h)::text,'UTF8')),'hex');
 insert into avuqo_compact_shadow.compact_first_snapshots values(d,'legacy',null,1,'synthetic-object');
 insert into avuqo_compact_shadow.compact_first_memberships values(d,'legacy','sku',h);
 insert into public.awin_bulk_import_jobs values(i,d,'15236','26513','completed',t,1,1);
 insert into avuqo_compact_shadow.fixture_payloads values(h,'sku','{"merchant_id":"15236","merchant_product_id":"sku","price":"12.50","currency":"","status":"excluded"}','{"merchant_id":"15236","merchant_product_id":"sku","price":12.50,"currency":"","status":"excluded"}');
 if avuqo_tyre_master_private.admit_pneus_receipt(i,d,'sku',f) is not null then raise exception 'Unsealed snapshot admitted'; end if;
 update avuqo_compact_shadow.compact_first_snapshots set sealed_at=t;
 if avuqo_tyre_master_private.admit_pneus_receipt(i,d,'sku',f) is not null then raise exception 'Missing validation admitted'; end if;
 insert into public.awin_private_snapshot_validations values('15236','26513',d,'synthetic-object',1,true,true,0,t);
 if avuqo_tyre_master_private.admit_pneus_receipt(gen_random_uuid(),d,'sku',f) is not null then raise exception 'Wrong import admitted'; end if;
 if avuqo_tyre_master_private.admit_pneus_receipt(i,d,'sku',repeat('b',64)) is not null then raise exception 'Wrong fingerprint admitted'; end if;
 if avuqo_tyre_master_private.admit_pneus_receipt(i,d,'missing',f) is not null then raise exception 'Unknown SKU admitted'; end if;
 update avuqo_compact_shadow.fixture_payloads set legacy=jsonb_set(legacy,'{currency}','"GBP"');
 if avuqo_tyre_master_private.admit_pneus_receipt(i,d,'sku',f) is not null then raise exception 'Payload disagreement admitted'; end if;
 update avuqo_compact_shadow.fixture_payloads set legacy=jsonb_set(legacy,'{currency}','""');
 update avuqo_compact_shadow.fixture_rights set allowed=false;
 begin
 perform avuqo_tyre_master_private.admit_pneus_receipt(i,d,'sku',f);
 raise exception 'Revoked rights admitted';
 exception when insufficient_privilege then null; end;
 update avuqo_compact_shadow.fixture_rights set allowed=true;
 if avuqo_tyre_master_private.admit_pneus_receipt(i,d,'sku',f) is distinct from f then raise exception 'Valid receipt rejected'; end if;
 if avuqo_tyre_master_private.admit_pneus_receipt(i,d,'sku',f) is distinct from f then raise exception 'Receipt retry failed'; end if;
 if (select count(*) from avuqo_tyre_master_private.source_receipts)<>1 then raise exception 'Receipt duplicated'; end if;
 if exists(select 1 from avuqo_tyre_master_private.masters) or exists(select 1 from avuqo_tyre_master_private.technical_reviews) then raise exception 'Receipt bypassed technical approval'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'avuqo_tyre_master_private.admit_pneus_receipt(uuid,text,text,text)','EXECUTE')) then raise exception 'Unexpected receipt execution grant'; end if;
end;
$receipt$;
rollback;

-- Synthetic reconciliation boundaries, never production supplier credentials.
create table public.awin_tyre_live_observations(advertiser_id text,feed_id text,snapshot_sha256 text,row_count integer,observed_at timestamptz,provenance text);
create table public.sources(connector_key text,status text,sync_enabled boolean,credential_status text,metadata jsonb);
create table public.affiliate_programs(provider text,region text,external_account_id text,metadata jsonb);
create table public.system_controls(control_key text,enabled boolean);
create table public.feed_import_records(id uuid primary key,import_id uuid,merchant_id text,merchant_product_id text,title text,price numeric,currency text,status text,reviewed_at timestamptz,metadata jsonb,image_url text);
create table public.awin_tyre_private_price_changes(record_id text,sku text,previous_price numeric,new_price numeric,snapshot_sha256 text,observed_at timestamptz);
\ir ../../docs/tyres/sql/master-tyres-uk-recheck-evidence-candidate.sql
\ir ../../docs/tyres/sql/master-tyres-uk-receipt-admission-candidate.sql
\ir ../../docs/tyres/sql/master-tyres-uk-verification-writer-candidate.sql
begin;
do $uk$
declare d text:=repeat('c',64); t timestamptz:=now(); rid uuid:=gen_random_uuid(); iid uuid:=gen_random_uuid(); p jsonb; h text; captured jsonb;
begin
 insert into public.awin_tyre_live_observations values('12715','93988',d,1,t,'current_authenticated_awin_full_download');
 insert into public.sources values('awin','active',true,'ready','{"owner_attested_release_enabled":true}');
 insert into public.affiliate_programs values('awin','GB','12715','{"publication_approved":true,"owner_joined_accepted_attestation":{"membership_status":"accepted"}}');
 insert into public.system_controls values('source_ingestion',true),('global_emergency_stop',false);
 insert into public.feed_import_records values(rid,iid,'12715','uk-sku','Synthetic tyre',10,'GBP','review',null,'{"feed_id":"93988","tracking_link_verified":true}',null);
 p:='[{"sku":"uk-sku","title":"Synthetic tyre","price":12,"link":"https://www.awin1.com/pclick.php?m=12715&a=3135746&p=synthetic","image":"https://example.invalid/image","stock":"in_stock","images":[],"source_row_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}]';
 if (select count(*) from public.recheck_tyres_uk_exact_private_batch(d,p))<>1 then raise exception 'Recheck failed'; end if;
 select fingerprint into h from avuqo_tyre_master_private.tyres_uk_recheck_evidence where record_id=rid::text;
 if h is null or (select price from public.feed_import_records where id=rid)<>12 or (select count(*) from public.awin_tyre_private_price_changes)<>1 then raise exception 'Capture or audit missing'; end if;
 if (select count(*) from public.recheck_tyres_uk_exact_private_batch(d,p))<>1 then raise exception 'Exact retry failed'; end if;
 if (select count(*) from avuqo_tyre_master_private.tyres_uk_recheck_evidence)<>1 or (select count(*) from public.awin_tyre_private_price_changes)<>1 then raise exception 'Duplicate capture or audit'; end if;
 begin
 perform public.recheck_tyres_uk_exact_private_batch(d,jsonb_set(p,'{0,price}','13'));
 raise exception 'Conflicting capture admitted';
 exception when raise_exception then
 if sqlerrm<>'Conflicting tyre recheck evidence' then raise; end if;
 end;
 if (select price from public.feed_import_records where id=rid)<>12 or (select count(*) from public.awin_tyre_private_price_changes)<>1 then raise exception 'Conflict rollback failed'; end if;
 if exists(select 1 from avuqo_tyre_master_private.source_receipts) then raise exception 'Capture bypassed receipt admission'; end if;
 if avuqo_tyre_master_private.admit_tyres_uk_receipt(d,rid::text,h) is not null then raise exception 'Unverified capture admitted'; end if;
 select payload into captured from avuqo_tyre_master_private.tyres_uk_recheck_evidence where record_id=rid::text;
 if avuqo_tyre_master_private.record_tyres_uk_archive_verification(d,rid::text,h,repeat('b',64),captured,'synthetic-verifier') is not null then raise exception 'Wrong raw row admitted by writer'; end if;
 if avuqo_tyre_master_private.record_tyres_uk_archive_verification(d,rid::text,h,repeat('a',64),jsonb_set(captured,'{price}','99'),'synthetic-verifier') is not null then raise exception 'Altered replay admitted by writer'; end if;
 update public.system_controls set enabled=true where control_key='global_emergency_stop';
 if avuqo_tyre_master_private.record_tyres_uk_archive_verification(d,rid::text,h,repeat('a',64),captured,'synthetic-verifier') is not null then raise exception 'Writer bypassed emergency stop'; end if;
 update public.system_controls set enabled=false where control_key='global_emergency_stop';
 if avuqo_tyre_master_private.record_tyres_uk_archive_verification(d,rid::text,h,repeat('a',64),captured,'synthetic-verifier') is distinct from h then raise exception 'Valid replay attestation refused'; end if;
 if avuqo_tyre_master_private.record_tyres_uk_archive_verification(d,rid::text,h,repeat('a',64),captured,'synthetic-verifier') is distinct from h then raise exception 'Verification retry failed'; end if;
 if (select count(*) from avuqo_tyre_master_private.tyres_uk_verified_rows)<>1 or exists(select 1 from avuqo_tyre_master_private.source_receipts) then raise exception 'Verification duplicated or bypassed admission'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'avuqo_tyre_master_private.record_tyres_uk_archive_verification(text,text,text,text,jsonb,text)','EXECUTE')) then raise exception 'Unexpected verification writer privilege'; end if;
 -- Reset only synthetic test evidence to exercise the receipt gate independently.
 delete from avuqo_tyre_master_private.tyres_uk_verified_rows where record_id=rid::text;
 insert into avuqo_tyre_master_private.tyres_uk_verified_rows values(d,rid::text,h,repeat('b',64),t,'synthetic-independent-verifier');
 if avuqo_tyre_master_private.admit_tyres_uk_receipt(d,rid::text,h) is not null then raise exception 'Wrong raw digest admitted'; end if;
 update avuqo_tyre_master_private.tyres_uk_verified_rows set raw_row_sha256=repeat('a',64),verified_at=t+interval '1 day';
 if avuqo_tyre_master_private.admit_tyres_uk_receipt(d,rid::text,h) is not null then raise exception 'Future verification admitted'; end if;
 update avuqo_tyre_master_private.tyres_uk_verified_rows set verified_at=t;
 if avuqo_tyre_master_private.admit_tyres_uk_receipt(d,rid::text,repeat('b',64)) is not null then raise exception 'Wrong fingerprint admitted'; end if;
 update public.system_controls set enabled=true where control_key='global_emergency_stop';
 if avuqo_tyre_master_private.admit_tyres_uk_receipt(d,rid::text,h) is not null then raise exception 'Emergency stop bypassed'; end if;
 update public.system_controls set enabled=false where control_key='global_emergency_stop';
 if avuqo_tyre_master_private.admit_tyres_uk_receipt(d,rid::text,h) is distinct from h then raise exception 'Verified receipt rejected'; end if;
 if avuqo_tyre_master_private.admit_tyres_uk_receipt(d,rid::text,h) is distinct from h then raise exception 'Receipt replay failed'; end if;
 if (select count(*) from avuqo_tyre_master_private.source_receipts)<>1 then raise exception 'Duplicate UK receipt'; end if;
 if exists(select 1 from avuqo_tyre_master_private.masters) or exists(select 1 from avuqo_tyre_master_private.technical_reviews) then raise exception 'Receipt bypassed technical review'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'avuqo_tyre_master_private.admit_tyres_uk_receipt(text,text,text)','EXECUTE') or has_table_privilege(r,'avuqo_tyre_master_private.tyres_uk_verified_rows','INSERT')) then raise exception 'Unexpected UK receipt privilege'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'avuqo_tyre_master_private.capture_tyres_uk_recheck(text,text,text,text,timestamptz,jsonb)','EXECUTE') or has_table_privilege(r,'avuqo_tyre_master_private.tyres_uk_recheck_evidence','INSERT')) then raise exception 'Unexpected capture grant'; end if;
end;
$uk$;
rollback;

\ir ../../docs/tyres/sql/master-technical-review-writer-candidate.sql
begin;
do $technical$
declare d text:=repeat('e',64); ev jsonb; refs jsonb; k text; rid uuid; mid uuid;
begin
 ev:='{"brand":"Michelin","model":"Pilot Sport 4","width":205,"profile":55,"rim":16,"load":"91","speed":"V","season":"summer","construction":"radial","xl":false,"runFlat":false,"oe":[],"suffix":"","verified":true}';
 k:='["tyre-exact-v1","MICHELIN","PILOT SPORT 4",205,55,16,"91","V","summer","RADIAL",false,false,[],""]';
 select jsonb_object_agg(f,jsonb_build_object('reference','synthetic:'||f,'method','manufacturer')) into refs
 from unnest(array['brand','model','width','profile','rim','load','speed','season','construction','xl','runFlat','oe','suffix','gtin']) f;
 if avuqo_tyre_master_private.stage_technical_review('review-import','12715','93988','test-sku',d,k,'04006381333931',ev,refs,'reviewer') is not null then raise exception 'Missing receipt admitted'; end if;
 insert into avuqo_tyre_master_private.source_receipts values('review-import','12715','93988','test-sku',d,'synthetic-source',now(),now());
 if avuqo_tyre_master_private.stage_technical_review('review-import','12715','93988','test-sku',d,k,'04006381333931',ev,refs-'runFlat','reviewer') is not null then raise exception 'Missing field reference admitted'; end if;
 if avuqo_tyre_master_private.stage_technical_review('review-import','12715','93988','test-sku',d,k,'04006381333931',jsonb_set(ev,'{xl}','true'),refs,'reviewer') is not null then raise exception 'Mismatched identity admitted'; end if;
 if avuqo_tyre_master_private.stage_technical_review('review-import','12715','93988','test-sku',d,k,'04006381333932',ev,refs,'reviewer') is not null then raise exception 'Invalid GTIN admitted'; end if;
 rid:=avuqo_tyre_master_private.stage_technical_review('review-import','12715','93988','test-sku',d,k,'04006381333931',ev,refs,'reviewer');
 if rid is null then raise exception 'Valid draft refused'; end if;
 if rid is distinct from avuqo_tyre_master_private.stage_technical_review('review-import','12715','93988','test-sku',d,k,'04006381333931',ev,refs,'reviewer') then raise exception 'Draft retry failed'; end if;
 if avuqo_tyre_master_private.link_approved_review(rid) is not null or avuqo_tyre_master_private.approve_technical_review(rid,'reviewer') is not null then raise exception 'Approval bypass'; end if;
 if rid is distinct from avuqo_tyre_master_private.approve_technical_review(rid,'independent-approver') then raise exception 'Approval failed'; end if;
 mid:=avuqo_tyre_master_private.link_approved_review(rid);
 if mid is null or mid is distinct from avuqo_tyre_master_private.link_approved_review(rid) then raise exception 'Approved linkage failed'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'avuqo_tyre_master_private.stage_technical_review(text,text,text,text,text,text,text,jsonb,jsonb,text)','EXECUTE') or has_function_privilege(r,'avuqo_tyre_master_private.approve_technical_review(uuid,text)','EXECUTE')) then raise exception 'Unexpected approval privilege'; end if;
end;
$technical$;
rollback;
