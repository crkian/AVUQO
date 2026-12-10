-- Review-only candidate, after pneus_compact_service_transport_candidate.sql.
-- Discover a single existing unsealed GBP capture before downloading again.
-- No rows are changed; no direct grants on compact tables.
begin;
create function avuqo_compact_shadow.next_pneus_capture()
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.compact_first_snapshots
 where normalization_version='gbp_v2' and sealed_at is null
 order by observed_at,digest limit 1;
 if not found then return null; end if;
 if not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots' and name=s.object_key)
 then raise exception 'compact capture archive missing' using errcode='23514'; end if;
 return jsonb_build_object('snapshot_sha256',s.digest,'snapshot_object_key',s.object_key,
 'validated_total',s.expected_rows,'normalization_version',s.normalization_version,
 'created_at',s.observed_at);
end $$;
revoke all on function avuqo_compact_shadow.next_pneus_capture() from public,anon,authenticated,service_role;
grant execute on function avuqo_compact_shadow.next_pneus_capture() to service_role;
create function public.next_pneus_compact_capture()
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if current_user<>'service_role' then raise exception 'compact capture denied' using errcode='42501'; end if;
 return avuqo_compact_shadow.next_pneus_capture();
end $$;
revoke all on function public.next_pneus_compact_capture() from public,anon,authenticated,service_role;
grant execute on function public.next_pneus_compact_capture() to service_role;
commit;
