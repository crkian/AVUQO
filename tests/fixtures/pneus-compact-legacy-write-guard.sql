-- Requires the preceding disposable versioned journal fixture. No production execution.
do $$ begin
 if current_database()<>'avuqo_tyres_ci_synthetic' then raise exception 'Wrong database'; end if;
end $$;
\ir ../../supabase/migrations/20261125133220_avuqo_compact_shadow_foundation.sql
\ir ../../supabase/migrations/20261202173000_pneus_compact_legacy_write_guard.sql
begin;
do $test$
declare old_job public.awin_bulk_import_jobs%rowtype; new_job public.awin_bulk_import_jobs%rowtype;
 d text:=repeat('a',64);
begin
 select * into strict old_job from public.awin_bulk_import_jobs where snapshot_sha256=d and normalization_version='legacy' and advertiser_id='15236';
 select * into strict new_job from public.awin_bulk_import_jobs where snapshot_sha256=d and normalization_version='gbp_v2' and advertiser_id='15236';
 -- Simulate completion of the second version without altering legacy evidence.
 update public.feed_import_runs set status='private_review',total_count=1,review_count=1 where id=new_job.private_import_id;
 update public.awin_bulk_import_jobs set state='completed',committed_rows=1,next_sequence=1,completed_at=now() where id=new_job.id;
 begin
  insert into avuqo_compact_shadow.snapshots(digest,journal_job_id,legacy_import_id,object_key,observed_at,expected_rows,expected_excluded)
  values(d,new_job.id,new_job.private_import_id,new_job.snapshot_object_key,now(),1,0);
  raise exception 'GBP v2 accepted by digest-only writer';
 exception when check_violation then if sqlerrm<>'compact v1 requires exact legacy journal binding' then raise; end if; end;
 begin
  insert into avuqo_compact_shadow.snapshots(digest,journal_job_id,legacy_import_id,object_key,observed_at,expected_rows,expected_excluded)
  values(d,old_job.id,new_job.private_import_id,old_job.snapshot_object_key,now(),1,1);
  raise exception 'Mismatched import accepted';
 exception when check_violation then if sqlerrm<>'compact v1 requires exact legacy journal binding' then raise; end if; end;
 insert into avuqo_compact_shadow.snapshots(digest,journal_job_id,legacy_import_id,object_key,observed_at,expected_rows,expected_excluded)
 values(d,old_job.id,old_job.private_import_id,old_job.snapshot_object_key,now(),1,1);
 if (select count(*) from avuqo_compact_shadow.snapshots)<>1 then raise exception 'Legacy compatibility failed'; end if;
 if has_function_privilege('service_role','avuqo_compact_shadow.require_legacy_snapshot_binding()','execute') or has_function_privilege('anon','avuqo_compact_shadow.require_legacy_snapshot_binding()','execute') or has_function_privilege('authenticated','avuqo_compact_shadow.require_legacy_snapshot_binding()','execute') then raise exception 'Unexpected API grant'; end if;
end $test$;
rollback;
drop schema avuqo_compact_shadow cascade;
