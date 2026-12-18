-- Read-only historical archive evidence and permission-expiry diagnostic.
-- Does not create source receipts, backdate validation or grant rights.
with target as (
 select s.digest,s.expected_rows,s.sealed_at,s.object_key,j.id job_id,j.private_import_id,j.created_at,j.completed_at
 from avuqo_compact_shadow.compact_first_snapshots s
 join public.awin_bulk_import_jobs j on j.snapshot_sha256=s.digest
  and j.advertiser_id='15236' and j.feed_id='26513' and j.normalization_version='legacy'
  and j.state='completed' and j.validated_total=s.expected_rows and j.committed_rows=s.expected_rows
 where s.normalization_version='legacy' and s.sealed_at is not null
), audited as (
 select t.*,a.audit_day,a.finished_at,a.outcome,a.archive_digest_verified,a.checked,a.matched,a.mismatched,
 count(*) over(partition by t.digest,a.audit_day) as possible_bindings
 from target t join public.awin_pneus_archive_audits a on a.observed_at=t.created_at
 where a.outcome='exact_normalized_parity' and a.archive_digest_verified=true
 and a.archive_rows=t.expected_rows and a.checked=t.expected_rows and a.matched=t.expected_rows and a.mismatched=0
 and a.finished_at>=t.completed_at
), permission as (
 select metadata->'owner_permission_attestation_2026_11_17'->>'recorded_date' as attestation_date,
 (metadata->'owner_permission_attestation_2026_11_17'->>'recorded_date')::timestamptz+interval '30 days' as internal_gate_expires
 from public.sources where connector_key='awin'
)
select a.digest,a.private_import_id,a.expected_rows,a.audit_day,a.finished_at,a.possible_bindings,
 exists(select 1 from storage.objects o where o.bucket_id='awin-bulk-private-snapshots' and o.name=a.object_key) as archive_present,
 p.attestation_date,p.internal_gate_expires,p.internal_gate_expires<=now() as internal_gate_expired,
 false as receipt_admission_authorized
from audited a cross join permission p
order by a.finished_at desc limit 10;
