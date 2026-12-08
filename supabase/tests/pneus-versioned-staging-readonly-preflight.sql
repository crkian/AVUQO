-- Read-only production compatibility assessment. Run before installation, never as migration.
begin transaction read only;
select
 (select count(*) from public.awin_bulk_import_jobs where advertiser_id='15236' and feed_id='26513' and snapshot_sha256 is not null) as pneus_jobs,
 (select count(*) from public.awin_bulk_import_jobs j left join public.feed_import_runs r on r.id=j.private_import_id left join public.large_feed_import_sessions s on s.import_id=r.id where j.advertiser_id='15236' and j.feed_id='26513' and j.snapshot_sha256 is not null and (r.merchant_id is distinct from '15236' or s.source_digest is distinct from j.snapshot_sha256 or j.snapshot_object_key is distinct from 'pneus-online/15236/26513/'||j.snapshot_sha256||'.csv.gz' or (r.filename is distinct from 'GENAWIN__26513__PNEUS_AUTO_'||left(j.snapshot_sha256,32)||'.csv.gz' and r.filename is distinct from 'GENAWIN__26513__PNEUS_GBP_V2_'||left(j.snapshot_sha256,32)||'.csv.gz'))) as bad_binding,
 (select max(validated_total) from public.awin_bulk_import_jobs where advertiser_id='15236' and feed_id='26513') as max_rows,
 (select count(*) from public.awin_bulk_import_jobs where advertiser_id='15236' and feed_id='26513' and state in ('running','retryable','snapshot_ready')) as pending,
 -- Zero pending jobs alone does not establish that previous deployments have drained.
 (select count(*) from public.awin_bulk_import_jobs where advertiser_id='15236' and feed_id='26513' and lease_expires_at>now()) as active_leases,
 (select count(*) from public.awin_private_cron_attempts where job_key='pneus_private_import' and state='started') as unfinalized_attempts,
 (select max(started_at) from public.awin_private_cron_attempts where job_key='pneus_private_import' and state='started') as latest_unfinalized_attempt_at,
 (select count(*) from information_schema.columns where table_schema='public' and table_name='awin_bulk_import_jobs' and column_name='normalization_version') as version_column_present,
 (select rolbypassrls from pg_roles where rolname='service_role') as service_bypass_rls,
 has_table_privilege('service_role','public.feed_import_runs','SELECT,INSERT') as run_grants,
 has_table_privilege('service_role','public.large_feed_import_sessions','SELECT,INSERT') as session_grants,
 has_table_privilege('service_role','public.awin_bulk_import_jobs','SELECT,INSERT,UPDATE') as job_grants,
 (select count(*) from public.user_roles where role='owner') as owner_count;
rollback;
