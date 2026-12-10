-- Review-only candidate. Apply after compact capture discovery candidate.
-- Registers only a verified GBP archive manifest; no legacy rows or publication.
begin;
create function avuqo_compact_shadow.register_pneus_capture(p_digest text,p_rows integer,p_excluded integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype; reused boolean;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_rows is null or p_rows not between 1 and 25000
 or p_excluded is null or p_excluded not between 0 and p_rows-1 then
 raise exception 'invalid compact capture manifest' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('avuqo-pneus-capture-registration',0));
 perform pg_advisory_xact_lock(hashtextextended('avuqo-pneus-compact-first:'||p_digest||':gbp_v2',0));
 perform avuqo_compact_shadow.require_pneus_rights();
 if not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots' and name='pneus-online/15236/26513/'||p_digest||'.csv.gz')
 then raise exception 'compact capture archive missing' using errcode='23514'; end if;
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version='gbp_v2';
 reused:=found;
 if reused then
  if s.expected_rows is distinct from p_rows or s.expected_excluded is distinct from p_excluded then
   raise exception 'compact capture manifest conflict' using errcode='23514'; end if;
 else
  if exists(select 1 from avuqo_compact_shadow.compact_first_snapshots where normalization_version='gbp_v2' and sealed_at is null) then
   raise exception 'compact capture queue occupied' using errcode='23514'; end if;
  perform avuqo_compact_shadow.begin_compact_first(p_digest,'gbp_v2',p_rows,p_excluded,clock_timestamp());
  select * into strict s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version='gbp_v2';
 end if;
 return jsonb_build_object('snapshot_sha256',s.digest,'snapshot_object_key',s.object_key,
 'validated_total',s.expected_rows,'normalization_version',s.normalization_version,
 'created_at',s.observed_at,'sealed',s.sealed_at is not null,'reused',reused);
end $$;
revoke all on function avuqo_compact_shadow.register_pneus_capture(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function avuqo_compact_shadow.register_pneus_capture(text,integer,integer) to service_role;
create function public.register_pneus_compact_capture(p_digest text,p_rows integer,p_excluded integer)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if current_user<>'service_role' then raise exception 'compact capture denied' using errcode='42501'; end if;
 return avuqo_compact_shadow.register_pneus_capture(p_digest,p_rows,p_excluded);
end $$;
revoke all on function public.register_pneus_compact_capture(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.register_pneus_compact_capture(text,integer,integer) to service_role;
commit;
