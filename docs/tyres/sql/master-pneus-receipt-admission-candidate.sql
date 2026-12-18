-- Candidate only: install after master evidence ledger and supplier source infrastructure.
-- Legacy reconstructed snapshots without validation cannot be admitted.
-- Receipt admission is private evidence storage, never technical approval or offer publication.
begin;
create function avuqo_tyre_master_private.admit_pneus_receipt(
 p_import uuid,p_snapshot text,p_sku text,p_expected_fingerprint text
) returns text language plpgsql security invoker set search_path=pg_catalog as $fn$
declare
 s record; j record; h text; payload jsonb; legacy jsonb; fingerprint text;
 validation_time timestamptz; ref text; existing record;
begin
 if p_import is null or p_snapshot is null or p_snapshot !~ '^[a-f0-9]{64}$'
 or p_sku is null or length(p_sku) not between 1 and 256 or btrim(p_sku)=''
 or p_expected_fingerprint is null or p_expected_fingerprint !~ '^[a-f0-9]{64}$' then return null; end if;
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.compact_first_snapshots
 where digest=p_snapshot and normalization_version='legacy' and sealed_at is not null;
 if not found then return null; end if;
 select * into j from public.awin_bulk_import_jobs
 where private_import_id=p_import and snapshot_sha256=p_snapshot
 and advertiser_id='15236' and feed_id='26513' and state='completed'
 and completed_at is not null and validated_total=s.expected_rows
 and committed_rows=validated_total and validated_total>0;
 if not found then return null; end if;
 select max(v.validated_at) into validation_time
 from public.awin_private_snapshot_validations v
 where v.advertiser_id='15236' and v.feed_id='26513' and v.snapshot_sha256=p_snapshot
 and v.object_key=s.object_key and v.actual_rows=s.expected_rows
 and v.rights_verified is true and v.ready_to_stage is true and v.critical_issues=0
 and v.validated_at<=j.completed_at;
 if validation_time is null then return null; end if;
 select row_hash into h from avuqo_compact_shadow.compact_first_memberships
 where digest=p_snapshot and normalization_version='legacy' and sku=p_sku;
 if not found then return null; end if;
 payload:=avuqo_compact_shadow.restore_versioned_row(h,p_sku);
 legacy:=avuqo_compact_shadow.legacy_row(p_import,p_sku);
 if payload is null or legacy is null or payload->>'merchant_id' is distinct from '15236'
 or payload->>'merchant_product_id' is distinct from p_sku then return null; end if;
 if not coalesce(payload=legacy or ((payload-'price')=(legacy-'price')
 and jsonb_typeof(payload->'price')='string' and jsonb_typeof(legacy->'price')='number'
 and payload->>'price'=legacy->>'price'),false) then return null; end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array('avuqo-tyre-pneus-receipt-v1',
 '15236','26513',p_import::text,p_snapshot,'legacy',p_sku,h)::text,'UTF8')),'hex');
 if fingerprint is distinct from p_expected_fingerprint then return null; end if;
 ref:=jsonb_build_array('pneus-compact-legacy',p_snapshot,p_sku,h)::text;
 insert into avuqo_tyre_master_private.source_receipts
 (import_id,advertiser_id,feed_id,sku,digest,source_record_ref,authenticated_at,completed_at)
 values(p_import::text,'15236','26513',p_sku,fingerprint,ref,validation_time,j.completed_at)
 on conflict(import_id,advertiser_id,feed_id,sku,digest) do nothing;
 select * into existing from avuqo_tyre_master_private.source_receipts
 where import_id=p_import::text and advertiser_id='15236' and feed_id='26513'
 and sku=p_sku and digest=fingerprint;
 if not found or existing.source_record_ref is distinct from ref
 or existing.completed_at is distinct from j.completed_at then raise exception 'Pneus receipt conflict'; end if;
 return fingerprint;
end;
$fn$;
revoke all on function avuqo_tyre_master_private.admit_pneus_receipt(uuid,text,text,text) from public,anon,authenticated,service_role;
commit;
