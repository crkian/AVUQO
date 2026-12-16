-- Read-only bounded legacy Pneus evidence preflight; no receipts or offers minted.
-- Fingerprints bind archive membership to the exact supplier and import, not publication rights.
with capture as materialized (
 select s.digest,s.normalization_version,j.private_import_id
 from avuqo_compact_shadow.compact_first_snapshots s
 join public.awin_bulk_import_jobs j on j.snapshot_sha256=s.digest
 where s.sealed_at is not null and s.normalization_version='legacy'
 and j.advertiser_id='15236' and j.feed_id='26513' and j.state='completed'
 and j.completed_at is not null and j.private_import_id is not null
 and j.validated_total=s.expected_rows and j.committed_rows=j.validated_total
 and j.validated_total>0
 order by s.sealed_at desc,j.completed_at desc,j.id limit 1
), sample as materialized (
 select c.*,m.sku,m.row_hash from capture c cross join lateral (
 select sku,row_hash from avuqo_compact_shadow.compact_first_memberships
 where digest=c.digest and normalization_version=c.normalization_version
 order by sku limit 100
 ) m
), restored as materialized (
 select *,avuqo_compact_shadow.restore_versioned_row(row_hash,sku) as payload,
 avuqo_compact_shadow.legacy_row(private_import_id,sku) as legacy from sample
), evidence as (
select sku,row_hash,private_import_id,digest,
 coalesce(payload->>'merchant_id'='15236' and payload->>'merchant_product_id'=sku,false) as supplier_sku_match,
 coalesce(payload=legacy,false) as strict_parity,
 coalesce((payload-'price')=(legacy-'price') and
 jsonb_typeof(payload->'price')='string' and jsonb_typeof(legacy->'price')='number'
 and payload->>'price'=legacy->>'price',false) as price_representation_only,
 coalesce(payload->>'currency'='GBP',false) as explicit_gbp,
 payload->>'status' as archived_status,
 encode(sha256(convert_to(jsonb_build_array('avuqo-tyre-pneus-receipt-v1',
 '15236','26513',private_import_id::text,digest,normalization_version,sku,row_hash)::text,'UTF8')),'hex') as candidate_fingerprint
from restored
)
select count(*) as sampled,count(*) filter(where supplier_sku_match) as supplier_matches,
 count(*) filter(where strict_parity) as strict_matches,
 count(*) filter(where price_representation_only) as representation_matches,
 count(*) filter(where explicit_gbp) as explicit_gbp,
 count(*) filter(where archived_status='excluded') as excluded,
 count(distinct candidate_fingerprint) as distinct_fingerprints from evidence;
