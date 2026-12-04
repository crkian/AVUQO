-- Disposable native PostgreSQL acceptance; actual RPC, synthetic dependencies.
do $$ begin
 if current_database()<>'avuqo_tyres_ci_synthetic' then raise exception 'Wrong database'; end if;
end $$;
begin;
alter table public.awin_bulk_import_jobs add column lease_token uuid;
alter table public.large_feed_import_sessions add column completed_at timestamptz, add column committed_count integer not null default 0, add column next_sequence integer not null default 0;
create table public.sources(connector_key text,status text,sync_enabled boolean,credential_status text,metadata jsonb);
create table public.affiliate_programs(provider text,region text,external_account_id text,metadata jsonb);
create table public.system_controls(control_key text,enabled boolean);
create table public.feed_import_records(import_id uuid,merchant_id text,merchant_product_id text,status text);
insert into public.sources values('awin','active',true,'ready','{"owner_attested_release_enabled":true}');
insert into public.affiliate_programs values('awin','GB','15236','{"publication_approved":true,"owner_joined_accepted_attestation":{"membership_status":"accepted"}}');
insert into public.system_controls values('source_ingestion',true),('global_emergency_stop',false);
\ir ../../supabase/migrations/20261202185500_pneus_terminal_private_reconciliation.sql
do $test$
declare j public.awin_bulk_import_jobs%rowtype; result jsonb; original_token uuid:=gen_random_uuid();
begin
 select * into strict j from public.awin_bulk_import_jobs where snapshot_sha256=repeat('a',64) and normalization_version='gbp_v2';
 update public.feed_import_runs set status='private_review',total_count=1,review_count=1,excluded_count=0 where id=j.private_import_id;
 update public.large_feed_import_sessions set completed_at=now(),committed_count=1,next_sequence=1 where import_id=j.private_import_id;
 update public.awin_bulk_import_jobs set state='running',attempt_count=20,lease_token=original_token,lease_expires_at=now()+interval '1 minute' where id=j.id;
 insert into public.feed_import_records values(j.private_import_id,'15236','synthetic','review');
 begin
  perform public.claim_private_awin_bulk_job(j.id,90);
  raise exception 'Active lease stolen';
 exception when others then if sqlerrm<>'Bulk job is not claimable' then raise; end if; end;
 update public.awin_bulk_import_jobs set lease_expires_at=now()-interval '1 minute' where id=j.id;
 update public.system_controls set enabled=true where control_key='global_emergency_stop';
 begin
  perform public.claim_private_awin_bulk_job(j.id,90);
  raise exception 'Emergency stop bypassed';
 exception when others then if sqlerrm<>'Awin source ingestion or emergency stop blocks private bulk claim' then raise; end if; end;
 update public.system_controls set enabled=false where control_key='global_emergency_stop';
 update public.feed_import_records set status='excluded' where import_id=j.private_import_id;
 begin
  perform public.claim_private_awin_bulk_job(j.id,90);
  raise exception 'Bad row counts accepted';
 exception when others then if sqlerrm<>'Finished private import checkpoint mismatch' then raise; end if; end;
 update public.feed_import_records set status='review' where import_id=j.private_import_id;
 result:=public.claim_private_awin_bulk_job(j.id,90);
 if result->>'terminal_reconciled' is distinct from 'true' or result->>'committed_rows' is distinct from '1' or result ? 'lease_token' then raise exception 'Terminal response invalid'; end if;
 if not exists(select 1 from public.awin_bulk_import_jobs where id=j.id and state='completed' and lease_token is null and lease_expires_at is null and committed_rows=1 and attempt_count=20 and next_sequence=1) then raise exception 'Terminal journal not repaired'; end if;
 if not exists(select 1 from public.feed_import_runs where id=j.private_import_id and status='private_review' and permission_status='unverified') then raise exception 'Import reopened'; end if;
 begin
  perform public.claim_private_awin_bulk_job(j.id,90);
  raise exception 'Completed job reclaimed';
 exception when others then if sqlerrm<>'Bulk job is not claimable' then raise; end if; end;
 if has_function_privilege('anon','public.claim_private_awin_bulk_job(uuid,integer)','execute') or has_function_privilege('authenticated','public.claim_private_awin_bulk_job(uuid,integer)','execute') or not has_function_privilege('service_role','public.claim_private_awin_bulk_job(uuid,integer)','execute') then raise exception 'Incorrect RPC privileges'; end if;
end $test$;
rollback;
