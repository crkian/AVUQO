-- Review candidate. Private assessment only; no canonical/public writes.
-- Install after private conversion receipts. No direct table grants.
begin;
create function avuqo_compact_shadow.service_next_private_assessment()
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype; c jsonb;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select m.* into s from avuqo_compact_shadow.compact_first_snapshots m
 left join avuqo_compact_shadow.conversion_checkpoints cp using(digest,normalization_version)
 where m.normalization_version='gbp_v2' and m.sealed_at is not null and coalesce(cp.complete,false)=false
 order by m.observed_at desc,m.digest limit 1;
 if not found then return null; end if;
 c:=avuqo_compact_shadow.lock_conversion_checkpoint(s.digest,s.normalization_version);
 if (c->>'complete')::boolean then return null; end if;
 return jsonb_build_object('manifest',jsonb_build_object('digest',s.digest,'version',s.normalization_version,'expected_rows',s.expected_rows,'sealed',true,'observed_at',s.observed_at),'checkpoint',c);
end $$;
-- Assessments from the service worker are advisory only. No public authority.
create function avuqo_compact_shadow.service_commit_private_assessment(p_digest text,p_version text,p_revision integer,p_after text,p_processed integer,p_assessments jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 return avuqo_compact_shadow.commit_private_conversion_page(p_digest,p_version,p_revision,p_after,p_processed,p_assessments);
end $$;
revoke all on function avuqo_compact_shadow.service_next_private_assessment() from public,anon,authenticated,service_role;
revoke all on function avuqo_compact_shadow.service_commit_private_assessment(text,text,integer,text,integer,jsonb) from public,anon,authenticated,service_role;
grant usage on schema avuqo_compact_shadow to service_role;
grant execute on function avuqo_compact_shadow.service_next_private_assessment() to service_role;
grant execute on function avuqo_compact_shadow.service_commit_private_assessment(text,text,integer,text,integer,jsonb) to service_role;
create function public.next_pneus_private_assessment()
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if current_user<>'service_role' then raise exception 'private assessment denied' using errcode='42501'; end if;
 return avuqo_compact_shadow.service_next_private_assessment();
end $$;
create function public.commit_pneus_private_assessment(p_digest text,p_version text,p_revision integer,p_after text,p_processed integer,p_assessments jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if current_user<>'service_role' then raise exception 'private assessment denied' using errcode='42501'; end if;
 return avuqo_compact_shadow.service_commit_private_assessment(p_digest,p_version,p_revision,p_after,p_processed,p_assessments);
end $$;
revoke all on function public.next_pneus_private_assessment() from public,anon,authenticated,service_role;
revoke all on function public.commit_pneus_private_assessment(text,text,integer,text,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.next_pneus_private_assessment() to service_role;
grant execute on function public.commit_pneus_private_assessment(text,text,integer,text,integer,jsonb) to service_role;
commit;
