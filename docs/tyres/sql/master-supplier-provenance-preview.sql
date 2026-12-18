-- Supplier-specific diagnostics; never mint receipts from these results.
-- Tyres UK: select one capture first, then use existing partial digest index.
with capture as materialized (
 select * from public.awin_tyre_live_observations
 where advertiser_id='12715' and feed_id='93988'
 and provenance='current_authenticated_awin_full_download'
 and snapshot_sha256 ~ '^[a-f0-9]{64}$'
 order by observed_at desc limit 1
)
select c.snapshot_sha256,c.observed_at,c.row_count,r.id,r.import_id,r.merchant_product_id
from capture c cross join lateral (
 select id,import_id,merchant_product_id from public.feed_import_records
 where merchant_id='12715' and status='review' and reviewed_at is null
 and metadata->>'feed_id'='93988'
 and metadata->>'live_feed_verification'='exact_authenticated_feed_digest_rechecked'
 and metadata->>'live_feed_digest'=c.snapshot_sha256
 order by title,merchant_product_id limit 100
) r;

-- Pneus: sealed legacy membership, bound to exact completed bulk job digest.
-- Membership hash alone is not evidence of technical identity or current pricing.
with capture as materialized (
 select s.digest,s.normalization_version,s.sealed_at,j.id as job_id,j.private_import_id
 from avuqo_compact_shadow.compact_first_snapshots s
 join public.awin_bulk_import_jobs j on j.snapshot_sha256=s.digest
 where j.advertiser_id='15236' and j.feed_id='26513' and j.state='completed'
 and j.completed_at is not null and s.sealed_at is not null
 and s.normalization_version='legacy' and j.validated_total=s.expected_rows
 and j.committed_rows=j.validated_total and j.validated_total>0
 order by s.sealed_at desc,j.completed_at desc,j.id limit 1
)
select c.*,m.sku,m.row_hash
from capture c cross join lateral (
 select sku,row_hash from avuqo_compact_shadow.compact_first_memberships
 where digest=c.digest and normalization_version=c.normalization_version
 order by sku limit 100
) m;
