-- Read-only diagnostic candidate for exact legacy supplier record provenance.
-- No receipt is minted here. A completed job and matching metadata are necessary,
-- not sufficient: authenticated capture and immutable row digest require independent verification.
select r.id as source_record_ref, r.import_id, r.merchant_id as advertiser_id,
 r.metadata->>'feed_id' as feed_id, r.merchant_product_id as sku,
 j.id as job_id, j.snapshot_sha256, j.completed_at,
 r.status as record_status, r.review_decision, r.reviewed_at,
 (r.reviewed_by is not null) as has_reviewer
from public.feed_import_records r
join public.feed_import_runs i on i.id=r.import_id and i.merchant_id=r.merchant_id
join public.awin_bulk_import_jobs j on j.private_import_id=i.id
 and j.advertiser_id=r.merchant_id and j.feed_id=r.metadata->>'feed_id'
where j.state='completed' and j.completed_at is not null
 and j.validated_total>0 and j.committed_rows=j.validated_total
 and j.snapshot_sha256 ~ '^[a-f0-9]{64}$'
 and i.status='private_review'
 and ((j.advertiser_id='12715' and j.feed_id='93988') or (j.advertiser_id='15236' and j.feed_id='26513'))
 and r.merchant_product_id is not null and btrim(r.merchant_product_id)<>''
order by r.id limit 100;
