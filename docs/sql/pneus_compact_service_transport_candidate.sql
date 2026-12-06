-- Candidate only: narrowly scoped server transport for the compact writer.
-- Install after compact-first resume candidate. No direct archive table grants,
-- no public SECURITY DEFINER functions, no publication or retention authority.
begin;
create function avuqo_compact_shadow.service_compact_write(
 p_operation text,p_digest text,p_version text,p_rows jsonb,p_sequence integer,
 p_expected_rows integer,p_expected_excluded integer,p_observed timestamptz)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 if p_operation is null or p_operation not in ('begin','checkpoint','append','seal')
  or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
  or p_version is null or p_version not in ('legacy','gbp_v2') then
  raise exception 'invalid compact transport request' using errcode='23514';
 end if;
 if not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots'
  and name='pneus-online/15236/26513/'||p_digest||'.csv.gz') then
  raise exception 'compact transport archive missing' using errcode='23514';
 end if;
 if p_operation='begin' then
  if p_rows is not null or p_sequence is not null or p_expected_rows is null
   or p_expected_excluded is null or p_observed is null then
   raise exception 'invalid compact begin request' using errcode='23514';
  end if;
  return to_jsonb(avuqo_compact_shadow.begin_compact_first(p_digest,p_version,p_expected_rows,p_expected_excluded,p_observed));
 end if;
 if p_expected_rows is not null or p_expected_excluded is not null or p_observed is not null then
  raise exception 'unexpected compact manifest arguments' using errcode='23514';
 end if;
 if p_operation='append' then
  if p_rows is null or p_sequence is null then raise exception 'invalid compact append request' using errcode='23514'; end if;
  return avuqo_compact_shadow.append_compact_first_chunk(p_digest,p_version,p_sequence,p_rows);
 end if;
 if p_rows is not null or p_sequence is not null then
  raise exception 'unexpected compact batch arguments' using errcode='23514';
 end if;
 if p_operation='checkpoint' then
  return avuqo_compact_shadow.compact_first_checkpoint(p_digest,p_version);
 end if;
 -- Concurrent completion/retry is idempotent, including a lost seal reply.
 select * into s from avuqo_compact_shadow.compact_first_snapshots
 where digest=p_digest and normalization_version=p_version for update;
 if not found then raise exception 'compact manifest missing' using errcode='23514'; end if;
 if s.sealed_at is not null then return to_jsonb(s.expected_rows); end if;
 return to_jsonb(avuqo_compact_shadow.seal_compact_first(p_digest,p_version));
end $$;

revoke all on function avuqo_compact_shadow.service_compact_write(text,text,text,jsonb,integer,integer,integer,timestamptz) from public,anon,authenticated,service_role;
grant usage on schema avuqo_compact_shadow to service_role;
grant execute on function avuqo_compact_shadow.service_compact_write(text,text,text,jsonb,integer,integer,integer,timestamptz) to service_role;

create function public.pneus_compact_private_write(
 p_operation text,p_digest text,p_version text,p_rows jsonb default null,p_sequence integer default null,
 p_expected_rows integer default null,p_expected_excluded integer default null,p_observed timestamptz default null)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if current_user<>'service_role' then raise exception 'compact transport denied' using errcode='42501'; end if;
 return avuqo_compact_shadow.service_compact_write(p_operation,p_digest,p_version,p_rows,p_sequence,p_expected_rows,p_expected_excluded,p_observed);
end $$;
revoke all on function public.pneus_compact_private_write(text,text,text,jsonb,integer,integer,integer,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.pneus_compact_private_write(text,text,text,jsonb,integer,integer,integer,timestamptz) to service_role;
commit;
