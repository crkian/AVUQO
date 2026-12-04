-- Preserve the dormant digest-keyed v1 pilot until a version-keyed durable writer is accepted.
-- No mutation of historical memberships, no new grants, no archive retention.
begin;
create function avuqo_compact_shadow.require_legacy_snapshot_binding() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if not exists (
  select 1 from public.awin_bulk_import_jobs j
  join public.feed_import_runs r on r.id=j.private_import_id
  join public.large_feed_import_sessions s on s.import_id=r.id
  where j.id=new.journal_job_id and j.private_import_id=new.legacy_import_id
   and j.advertiser_id='15236' and j.feed_id='26513' and j.state='completed'
   and j.normalization_version='legacy' and j.snapshot_sha256=new.digest
   and j.snapshot_object_key=new.object_key and j.validated_total=new.expected_rows
   and j.committed_rows=new.expected_rows and s.source_digest=new.digest
   and r.merchant_id='15236' and r.filename='GENAWIN__26513__PNEUS_AUTO_'||left(new.digest,32)||'.csv.gz'
   and r.status='private_review' and r.permission_status='unverified'
   and r.total_count=new.expected_rows and r.excluded_count=new.expected_excluded
 ) then raise exception 'compact v1 requires exact legacy journal binding' using errcode='23514'; end if;
 return new;
end;
$$;
create trigger compact_v1_legacy_binding before insert on avuqo_compact_shadow.snapshots
 for each row execute function avuqo_compact_shadow.require_legacy_snapshot_binding();
revoke all on function avuqo_compact_shadow.require_legacy_snapshot_binding() from public,anon,authenticated,service_role;
comment on trigger compact_v1_legacy_binding on avuqo_compact_shadow.snapshots is
 'Digest-keyed v1 is legacy-only. GBP v2 must not be persisted through this writer. Existing rows remain untouched.';
commit;
