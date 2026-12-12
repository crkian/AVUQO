-- AVUQO read-only pre-install compatibility report, frozen source 0ea26e1.
-- Run before versioned staging, not after compact installation.
-- No writes, no function execution except PostgreSQL catalog helpers.
-- A pass is not cutover approval or proof of supplier archive parity.
with expected(name,body) as (values
('deny_mutation', $expected$
begin raise exception 'compact shadow rows are immutable' using errcode='23514'; end;
$expected$),
('guard_membership', $expected$
declare v_sealed timestamptz;
begin
 select sealed_at into v_sealed from avuqo_compact_shadow.snapshots where digest=new.snapshot_digest for update;
 if not found then raise exception 'unknown snapshot' using errcode='23503'; end if;
 if v_sealed is not null then raise exception 'snapshot already sealed' using errcode='23514'; end if;
 return new;
end;
$expected$),
('guard_snapshot', $expected$
declare v_count bigint; v_excluded bigint;
begin
 if tg_op='DELETE' then raise exception 'snapshot deletion not permitted' using errcode='23514'; end if;
 if tg_op='INSERT' then
  if new.sealed_at is not null then raise exception 'cannot insert sealed snapshot' using errcode='23514'; end if;
  return new;
 end if;
 if old.sealed_at is not null or new.sealed_at is null or
   (to_jsonb(old)-'sealed_at') is distinct from (to_jsonb(new)-'sealed_at')
 then raise exception 'snapshot mutation not permitted' using errcode='23514'; end if;
 select count(*),count(*) filter(where o.payload->>'status'='excluded')
 into v_count,v_excluded
 from avuqo_compact_shadow.memberships m
 join avuqo_compact_shadow.observation_payloads o on o.hash=m.observation_hash
 where m.snapshot_digest=old.digest;
 if v_count<>old.expected_rows or v_excluded<>old.expected_excluded
 then raise exception 'snapshot completeness mismatch' using errcode='23514'; end if;
 return new;
end;
$expected$),
('require_complete_at_commit', $expected$
begin
 if not exists(select 1 from avuqo_compact_shadow.snapshots s where s.digest=new.digest and s.sealed_at is not null)
 then raise exception 'unsealed compact transaction' using errcode='23514'; end if;
 return null;
end;
$expected$),
('pool_payload', $expected$
declare v jsonb; h text; old_payload jsonb;
begin
 if p_kind is null or p_kind not in ('content','observation') or p_canonical is null or octet_length(p_canonical)>262144
 then raise exception 'invalid compact payload' using errcode='23514'; end if;
 v:=p_canonical::jsonb;
 if jsonb_typeof(v)<>'object' then raise exception 'invalid compact object' using errcode='23514'; end if;
 h:=encode(sha256(convert_to('pneus-shadow-v1'||chr(10)||p_kind||chr(10)||p_canonical,'UTF8')),'hex');
 if p_kind='content' then
  insert into avuqo_compact_shadow.content_payloads(hash,payload) values(h,v) on conflict(hash) do nothing;
  select payload into old_payload from avuqo_compact_shadow.content_payloads where hash=h;
 else
  insert into avuqo_compact_shadow.observation_payloads(hash,payload) values(h,v) on conflict(hash) do nothing;
  select payload into old_payload from avuqo_compact_shadow.observation_payloads where hash=h;
 end if;
 if old_payload is distinct from v then raise exception 'compact hash collision' using errcode='23514'; end if;
 return h;
end;
$expected$),
('require_pneus_rights', $expected$
begin
 if (select count(*) from public.system_controls where (control_key='source_ingestion' and enabled=true) or (control_key='global_emergency_stop' and enabled=false))<>2
 or not exists(select 1 from public.sources s where s.connector_key='awin' and s.status='active' and s.sync_enabled and s.credential_status='ready'
  and s.metadata->>'owner_attested_release_enabled'='true'
  and s.metadata->'owner_publication_authorization'->>'status'='granted'
  and s.metadata->'owner_publication_authorization'->>'automation_requested'='true'
  and s.metadata->'owner_permission_attestation_2026_11_17'->>'evidence_kind'='explicit_owner_chat_attestation'
  and s.metadata->'owner_permission_attestation_2026_11_17'->>'not_a_merchant_terms_expiry_claim'='true'
  and s.metadata->'owner_permission_attestation_2026_11_17'->>'scope_as_stated'='all accepted Awin programmes, public product listings and publisher-supplied product images'
  and (s.metadata->'owner_permission_attestation_2026_11_17'->>'recorded_date')::timestamptz between clock_timestamp()-interval '30 days' and clock_timestamp()+interval '5 minutes'
  and (select count(*) from jsonb_array_elements(s.metadata->'awin_advertisers') a where a->>'advertiser_id'='15236' and a->>'joined_programme_observed'='true')=1
  and exists(select 1 from jsonb_array_elements(s.metadata->'awin_advertisers') a where a->>'advertiser_id'='15236' and a->>'joined_programme_observed'='true' and (nullif(a->>'valid_until','') is null or (a->>'valid_until')::timestamptz>clock_timestamp())))
 or not exists(select 1 from public.affiliate_programs p where p.provider='awin' and p.region='GB' and p.external_account_id='15236'
 and p.metadata->>'publication_approved'='true' and p.metadata->'owner_joined_accepted_attestation'->>'membership_status'='accepted')
 then raise exception 'private source rights or controls blocked' using errcode='23514'; end if;
end;
$expected$),
('begin_verified_snapshot', $expected$
declare j public.awin_bulk_import_jobs%rowtype; r public.feed_import_runs%rowtype; s public.large_feed_import_sessions%rowtype;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into j from public.awin_bulk_import_jobs where id=p_job and advertiser_id='15236' and feed_id='26513' and state='completed';
 if not found or p_digest is null or p_digest is distinct from j.snapshot_sha256
 or j.validated_total is null or j.validated_total not between 1 and 25000 or j.committed_rows is distinct from j.validated_total
 or j.snapshot_object_key is distinct from 'pneus-online/15236/26513/'||p_digest||'.csv.gz'
 then raise exception 'invalid snapshot journal' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('avuqo-pneus:'||p_digest,0));
 select * into r from public.feed_import_runs where id=j.private_import_id;
 select * into s from public.large_feed_import_sessions where import_id=j.private_import_id;
 if r.id is null or r.merchant_id is distinct from '15236' or r.status is distinct from 'private_review'
 or r.permission_status is distinct from 'unverified' or r.total_count is distinct from j.validated_total
 or r.excluded_count is null or s.completed_at is null or s.source_digest is distinct from p_digest
 or s.committed_count is distinct from j.validated_total
 or not exists(select 1 from storage.objects o where o.bucket_id='awin-bulk-private-snapshots' and o.name=j.snapshot_object_key)
 then raise exception 'legacy journal mismatch' using errcode='23514'; end if;
 if exists(select 1 from avuqo_compact_shadow.snapshots where digest=p_digest)
 then raise exception 'snapshot already exists' using errcode='23514'; end if;
 insert into avuqo_compact_shadow.snapshots(digest,journal_job_id,legacy_import_id,object_key,observed_at,expected_rows,expected_excluded)
 values(p_digest,j.id,r.id,j.snapshot_object_key,j.created_at,j.validated_total,r.excluded_count);
 return p_digest;
end;
$expected$),
('reconstruct_row', $expected$
declare m jsonb;
begin
 m:=p_content->'metadata';
 if p_sku is null or length(p_sku) not between 1 and 250
 or jsonb_typeof(p_content) is distinct from 'object' or jsonb_typeof(p_observation) is distinct from 'object'
 or jsonb_typeof(m) is distinct from 'object' or jsonb_typeof(m->'source_catalogue_fields') is distinct from 'object'
 or jsonb_typeof(p_observation->'termFields') is distinct from 'object'
 or m->>'feed_id' is distinct from '26513' or m->>'release_approved' is distinct from 'false'
 or m->>'tyre_fitment_verified' is distinct from 'false' or m->>'source_image_rights_confirmed' is distinct from 'false'
 or m->>'source_description_rights_confirmed' is distinct from 'false'
 or (p_observation->>'source_currency_explicit' is distinct from 'true' and (p_observation->>'status' is distinct from 'excluded' or p_observation->>'currency' is distinct from ''))
 then raise exception 'private row gate failed' using errcode='23514'; end if;
 return (p_content-'metadata')||jsonb_build_object('merchant_id','15236','merchant_product_id',p_sku,
 'price',nullif(p_observation->>'price','')::numeric,'currency',p_observation->'currency','status',p_observation->'status','reasons',p_observation->'reasons',
 'metadata',(m-'source_catalogue_fields')||(p_observation-array['price','currency','status','reasons','termFields'])
 ||jsonb_build_object('source_updated_at',p_updated,'source_catalogue_fields',(m->'source_catalogue_fields')||(p_observation->'termFields')));
end;
$expected$),
('legacy_row', $expected$
 select case when count(*)=1 then (jsonb_agg(jsonb_build_object('merchant_id',f.merchant_id,'merchant_product_id',f.merchant_product_id,
 'awin_product_id',f.awin_product_id,'title',f.title,'price',f.price,'currency',f.currency,'brand',f.brand,'category',f.category,
 'status',f.status,'reasons',f.reasons,'image_url',f.image_url,'metadata',f.metadata)))->0 else null end
 from public.feed_import_records f where f.import_id=p_import and f.merchant_product_id=p_sku and f.merchant_id='15236';
$expected$),
('append_verified_batch', $expected$
declare s avuqo_compact_shadow.snapshots%rowtype; x jsonb; c jsonb; o jsonb; sku text; ch text; oh text; n integer;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or octet_length(p_rows::text)>16777216 then raise exception 'invalid batch' using errcode='23514'; end if;
 n:=jsonb_array_length(p_rows);
 if n not between 1 and 250 then raise exception 'invalid batch size' using errcode='23514'; end if;
 select * into s from avuqo_compact_shadow.snapshots where digest=p_digest for update;
 if not found or s.sealed_at is not null then raise exception 'snapshot not writable' using errcode='23514'; end if;
 if (select count(*) from avuqo_compact_shadow.memberships where snapshot_digest=p_digest)+n>s.expected_rows then raise exception 'batch exceeds expected rows' using errcode='23514'; end if;
 for x in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(x)<>'object' or jsonb_typeof(x->'sku') is distinct from 'string'
  or jsonb_typeof(x->'content_text') is distinct from 'string' or jsonb_typeof(x->'observation_text') is distinct from 'string'
  or coalesce(jsonb_typeof(x->'source_updated_at'),'missing') not in ('string','null')
  or octet_length(x->>'content_text')>262144 or octet_length(x->>'observation_text')>262144
  then raise exception 'invalid batch row' using errcode='23514'; end if;
  sku:=x->>'sku'; c:=(x->>'content_text')::jsonb; o:=(x->>'observation_text')::jsonb;
  if avuqo_compact_shadow.reconstruct_row(sku,c,o,x->>'source_updated_at') is distinct from avuqo_compact_shadow.legacy_row(s.legacy_import_id,sku)
  then raise exception 'legacy normalized row mismatch' using errcode='23514'; end if;
  ch:=avuqo_compact_shadow.pool_payload('content',x->>'content_text'); oh:=avuqo_compact_shadow.pool_payload('observation',x->>'observation_text');
  insert into avuqo_compact_shadow.memberships(snapshot_digest,sku,content_hash,observation_hash,source_updated_at)
  values(p_digest,sku,ch,oh,x->>'source_updated_at');
 end loop;
 return n;
end;
$expected$),
('seal_verified_snapshot', $expected$
declare s avuqo_compact_shadow.snapshots%rowtype; n bigint;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.snapshots where digest=p_digest for update;
 if not found or s.sealed_at is not null then raise exception 'snapshot not writable' using errcode='23514'; end if;
 select count(*) into n from public.feed_import_records f where f.import_id=s.legacy_import_id;
 if n<>s.expected_rows then raise exception 'legacy count drift' using errcode='23514'; end if;
 if exists(select 1 from avuqo_compact_shadow.memberships m join avuqo_compact_shadow.content_payloads c on c.hash=m.content_hash
 join avuqo_compact_shadow.observation_payloads o on o.hash=m.observation_hash where m.snapshot_digest=p_digest
 and avuqo_compact_shadow.reconstruct_row(m.sku,c.payload,o.payload,m.source_updated_at) is distinct from avuqo_compact_shadow.legacy_row(s.legacy_import_id,m.sku))
 then raise exception 'legacy parity drift' using errcode='23514'; end if;
 update avuqo_compact_shadow.snapshots set sealed_at=clock_timestamp() where digest=p_digest;
 return s.expected_rows;
end;
$expected$)
), checked as (
 select e.name,count(p.oid)=1 as unique_function,
 coalesce(bool_and(p.prosrc=e.body),false) as body_equal,
 coalesce(bool_and(not p.prosecdef and p.proconfig=array['search_path=pg_catalog']),false) as security_equal,
 coalesce(bool_and(not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE') and not has_function_privilege('service_role',p.oid,'EXECUTE')),false) as private
 from expected e left join pg_namespace n on n.nspname='avuqo_compact_shadow'
 left join pg_proc p on p.pronamespace=n.oid and p.proname=e.name
 group by e.name
), journal as (
 select count(*) as digest_jobs,
 count(*) filter(where j.snapshot_sha256 !~ '^[a-f0-9]{64}$' or r.merchant_id is distinct from '15236' or s.source_digest is distinct from j.snapshot_sha256 or j.snapshot_object_key is distinct from 'pneus-online/15236/26513/'||j.snapshot_sha256||'.csv.gz' or (r.filename is distinct from 'GENAWIN__26513__PNEUS_AUTO_'||left(j.snapshot_sha256,32)||'.csv.gz' and r.filename is distinct from 'GENAWIN__26513__PNEUS_GBP_V2_'||left(j.snapshot_sha256,32)||'.csv.gz')) as bad_bindings
 from public.awin_bulk_import_jobs j left join public.feed_import_runs r on r.id=j.private_import_id left join public.large_feed_import_sessions s on s.import_id=r.id
 where j.advertiser_id='15236' and j.feed_id='26513' and j.snapshot_sha256 is not null
), gates as (
 select 'foundation_bodies_and_private_execution' as gate, (select count(*)=11 and bool_and(unique_function and body_equal and security_equal and private) from checked) as passed
 union all select 'no_unexpected_foundation_functions', (select count(*)=11 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='avuqo_compact_shadow')
 union all select 'historical_journal_bindings', (select digest_jobs>0 and bad_bindings=0 from journal)
 union all select 'all_legacy_jobs_drained', not exists(select 1 from public.awin_bulk_import_jobs where advertiser_id='15236' and feed_id='26513' and state in ('running','retryable','snapshot_ready'))
 union all select 'private_archive_bucket', exists(select 1 from storage.buckets where id='awin-bulk-private-snapshots' and public=false)
 union all select 'legacy_unique_index_present', exists(select 1 from pg_index where indexrelid=to_regclass('public.awin_bulk_jobs_snapshot_identity') and indisunique and indisvalid and indisready and indrelid='public.awin_bulk_import_jobs'::regclass)
 union all select 'versioned_journal_not_installed', not exists(select 1 from pg_attribute where attrelid='public.awin_bulk_import_jobs'::regclass and attname='normalization_version' and not attisdropped)
 union all select 'compact_targets_absent', not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='avuqo_compact_shadow' and c.relname in ('versioned_snapshots','versioned_row_payloads','versioned_memberships','compact_first_snapshots','compact_first_memberships','compact_first_chunks'))
)
select gate,passed from gates
union all select 'ALL_PRE_STAGING_CHECKS',coalesce(bool_and(passed),false) from gates
order by gate;
