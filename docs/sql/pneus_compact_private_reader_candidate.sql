-- Review-only follow-on to the atomic compact capture release.
-- No legacy staging writes, publication, deletion or direct table grants.
begin;
set local lock_timeout='3s';
create function avuqo_compact_shadow.service_compact_read(p_digest text,p_version text,p_after text,p_limit integer)
returns table(sku text,payload jsonb)
language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
 or p_version is distinct from 'gbp_v2'
 or p_after is null or length(p_after)>250 or p_after<>btrim(p_after)
 or p_limit is null or p_limit not between 1 and 250 then
 raise exception 'invalid compact reader request' using errcode='23514';
 end if;
 if not exists(select 1 from avuqo_compact_shadow.compact_first_snapshots s
 join storage.objects o on o.bucket_id='awin-bulk-private-snapshots' and o.name=s.object_key
 join storage.buckets b on b.id=o.bucket_id and b.public=false
 where s.digest=p_digest and s.normalization_version=p_version and s.sealed_at is not null) then
 raise exception 'sealed private archive unavailable' using errcode='23514';
 end if;
 return query select r.sku,r.payload from avuqo_compact_shadow.read_sealed_compact_first(p_digest,p_version,p_after,p_limit) r;
end $$;
revoke all on function avuqo_compact_shadow.service_compact_read(text,text,text,integer) from public,anon,authenticated,service_role;
grant usage on schema avuqo_compact_shadow to service_role;
grant execute on function avuqo_compact_shadow.service_compact_read(text,text,text,integer) to service_role;
create function public.pneus_compact_private_read(p_digest text,p_version text,p_after text default '',p_limit integer default 250)
returns table(sku text,payload jsonb)
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if current_user<>'service_role' then raise exception 'compact reader denied' using errcode='42501'; end if;
 return query select r.sku,r.payload from avuqo_compact_shadow.service_compact_read(p_digest,p_version,p_after,p_limit) r;
end $$;
revoke all on function public.pneus_compact_private_read(text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.pneus_compact_private_read(text,text,text,integer) to service_role;
commit;
