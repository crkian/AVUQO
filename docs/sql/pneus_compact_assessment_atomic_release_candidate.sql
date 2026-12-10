-- Review-only atomic assessment extension. Do not install without separate approval.
-- Source commit: 4967b527130cb31684f7dfc923841c31d15dbd95
-- Requires installed atomic capture foundation. Keep assessment feature flag off.
begin;
set local lock_timeout='3s';
set local statement_timeout='120s';
do $assessment_release_gate$
begin
 if to_regclass('avuqo_compact_shadow.compact_first_snapshots') is null
 or to_regclass('avuqo_compact_shadow.compact_first_memberships') is null
 or to_regclass('public.awin_private_cron_attempts') is null
 or to_regprocedure('avuqo_compact_shadow.require_pneus_rights()') is null
 or to_regprocedure('avuqo_compact_shadow.deny_mutation()') is null
 or to_regprocedure('avuqo_compact_shadow.read_sealed_compact_first(text,text,text,integer)') is null
 then raise exception 'assessment release prerequisites missing'; end if;
 if not exists(select 1 from storage.buckets where id='awin-bulk-private-snapshots' and public=false)
 then raise exception 'private archive bucket unavailable'; end if;
 if to_regclass('avuqo_compact_shadow.conversion_checkpoints') is not null
 or to_regclass('avuqo_compact_shadow.conversion_page_receipts') is not null
 or to_regprocedure('public.pneus_compact_private_read(text,text,text,integer)') is not null
 or to_regprocedure('public.next_pneus_private_assessment()') is not null
 or to_regprocedure('public.commit_pneus_private_assessment(text,text,integer,text,integer,jsonb)') is not null
 or exists(select 1 from pg_attribute where attrelid=to_regclass('public.awin_private_cron_attempts') and attname='pneus_private_assessment' and not attisdropped)
 then raise exception 'assessment release target already exists; reconcile before installation'; end if;
end $assessment_release_gate$;

-- Source: pneus_compact_private_reader_candidate.sql
-- Git blob: 339b9171c5bfda09d6de3c82b2f2c8ee9ea190f2
-- Review-only follow-on to the atomic compact capture release.
-- No legacy staging writes, publication, deletion or direct table grants.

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


-- Source: pneus_compact_conversion_checkpoint_candidate.sql
-- Git blob: 4d6b13e5bb851f420a1d37a7e637fa47a05c61c8
-- Review-only database checkpoint foundation. Install after private reader.
-- Intentionally no service-role execution grant for mutation: a future
-- catalogue transaction must call this routine only after its own writes.

create table avuqo_compact_shadow.conversion_checkpoints (
 digest text not null,
 normalization_version text not null check(normalization_version='gbp_v2'),
 cursor_sku text not null default '' check(length(cursor_sku)<=250 and cursor_sku=btrim(cursor_sku)),
 processed integer not null default 0 check(processed between 0 and 25000),
 revision integer not null default 0 check(revision between 0 and 25000),
 complete boolean not null default false,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(digest,normalization_version),
 foreign key(digest,normalization_version) references avuqo_compact_shadow.compact_first_snapshots(digest,normalization_version),
 check((processed=0)=(cursor_sku=''))
);
alter table avuqo_compact_shadow.conversion_checkpoints enable row level security;
revoke all on avuqo_compact_shadow.conversion_checkpoints from public,anon,authenticated,service_role;

create function avuqo_compact_shadow.lock_conversion_checkpoint(p_digest text,p_version text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare c avuqo_compact_shadow.conversion_checkpoints%rowtype; s avuqo_compact_shadow.compact_first_snapshots%rowtype;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version=p_version and sealed_at is not null;
 if not found or p_version is distinct from 'gbp_v2' or not exists(select 1 from storage.objects o join storage.buckets b on b.id=o.bucket_id where b.id='awin-bulk-private-snapshots' and b.public=false and o.name=s.object_key)
 then raise exception 'conversion archive unavailable' using errcode='23514'; end if;
 insert into avuqo_compact_shadow.conversion_checkpoints(digest,normalization_version) values(p_digest,p_version) on conflict do nothing;
 select * into strict c from avuqo_compact_shadow.conversion_checkpoints where digest=p_digest and normalization_version=p_version for update;
 return jsonb_build_object('digest',c.digest,'version',c.normalization_version,'after',c.cursor_sku,'processed',c.processed,'revision',c.revision,'complete',c.complete);
end $$;

-- This primitive cannot prove catalogue writes occurred. Keep DBA-only
-- until an audited, fixed-purpose transaction couples conversion and cursor.
create function avuqo_compact_shadow.advance_conversion_checkpoint(p_digest text,p_version text,p_revision integer,p_after text,p_processed integer,p_skus text[])
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare c jsonb; s avuqo_compact_shadow.compact_first_snapshots%rowtype; actual text[]; n integer; last_sku text; total integer;
begin
 c:=avuqo_compact_shadow.lock_conversion_checkpoint(p_digest,p_version);
 if p_revision is null or p_after is null or p_processed is null then raise exception 'invalid prior checkpoint' using errcode='23514'; end if;
 if (c->>'revision')::integer<>p_revision or c->>'after'<>p_after or (c->>'processed')::integer<>p_processed then return jsonb_build_object('status','conflict'); end if;
 if (c->>'complete')::boolean then raise exception 'conversion already complete' using errcode='23514'; end if;
 n:=cardinality(p_skus);
 if n is null or n not between 1 and 250 then raise exception 'invalid conversion page size' using errcode='23514'; end if;
 select * into strict s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version=p_version;
 select array_agg(q.sku order by q.sku) into actual from
 (select m.sku from avuqo_compact_shadow.compact_first_memberships m where m.digest=p_digest and m.normalization_version=p_version and m.sku>p_after order by m.sku limit n) q;
 if actual is distinct from p_skus or p_processed+n>s.expected_rows then raise exception 'conversion page mismatch' using errcode='23514'; end if;
 last_sku:=actual[n]; total:=p_processed+n;
 if (total=s.expected_rows) is distinct from (not exists(select 1 from avuqo_compact_shadow.compact_first_memberships m where m.digest=p_digest and m.normalization_version=p_version and m.sku>last_sku)) then raise exception 'conversion terminal mismatch' using errcode='23514'; end if;
 update avuqo_compact_shadow.conversion_checkpoints set cursor_sku=last_sku,processed=total,revision=p_revision+1,complete=(total=s.expected_rows),updated_at=clock_timestamp() where digest=p_digest and normalization_version=p_version;
 return jsonb_build_object('status','committed','revision',p_revision+1,'processed',total,'after',last_sku);
end $$;
revoke all on function avuqo_compact_shadow.lock_conversion_checkpoint(text,text) from public,anon,authenticated,service_role;
revoke all on function avuqo_compact_shadow.advance_conversion_checkpoint(text,text,integer,text,integer,text[]) from public,anon,authenticated,service_role;


-- Source: pneus_compact_private_conversion_receipts_candidate.sql
-- Git blob: 3e20771da58d3b194b842a3e416a5f8e3a999987
-- Review candidate: private assessment receipts, NOT catalogue publication.
-- Requires private reader and conversion checkpoint candidates.

create table avuqo_compact_shadow.conversion_page_receipts (
 digest text not null,
 normalization_version text not null,
 revision integer not null check(revision between 1 and 25000),
 first_sku text not null,
 last_sku text not null,
 row_count integer not null check(row_count between 1 and 250),
 held_count integer not null check(held_count between 0 and row_count),
 assessment_sha256 text not null check(assessment_sha256 ~ '^[a-f0-9]{64}$'),
 assessed_at timestamptz not null default clock_timestamp(),
 primary key(digest,normalization_version,revision),
 foreign key(digest,normalization_version) references avuqo_compact_shadow.conversion_checkpoints(digest,normalization_version)
);
alter table avuqo_compact_shadow.conversion_page_receipts enable row level security;
revoke all on avuqo_compact_shadow.conversion_page_receipts from public,anon,authenticated,service_role;
create trigger conversion_receipts_immutable before update or delete on avuqo_compact_shadow.conversion_page_receipts for each row execute function avuqo_compact_shadow.deny_mutation();

-- DBA-only. The caller's assessment is advisory; never a public release grant.
-- Record compact page-level receipts, with no product payload copies.
create function avuqo_compact_shadow.commit_private_conversion_page(p_digest text,p_version text,p_revision integer,p_after text,p_processed integer,p_assessments jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare c jsonb; item jsonb; skus text[]; n integer; held integer; result jsonb;
begin
 c:=avuqo_compact_shadow.lock_conversion_checkpoint(p_digest,p_version);
 if p_revision is null or p_after is null or p_processed is null then raise exception 'invalid prior checkpoint' using errcode='23514'; end if;
 if (c->>'revision')::integer<>p_revision or c->>'after'<>p_after or (c->>'processed')::integer<>p_processed then return jsonb_build_object('status','conflict'); end if;
 if jsonb_typeof(p_assessments) is distinct from 'array' or octet_length(p_assessments::text)>524288 then raise exception 'invalid conversion assessments' using errcode='23514'; end if;
 n:=jsonb_array_length(p_assessments);
 if n not between 1 and 250 then raise exception 'invalid conversion assessment size' using errcode='23514'; end if;
 for item in select value from jsonb_array_elements(p_assessments) loop
  if jsonb_typeof(item) is distinct from 'object' or item->>'digest' is distinct from p_digest or item->>'version' is distinct from p_version
   or jsonb_typeof(item->'sku') is distinct from 'string' or item->>'sku'='' or length(item->>'sku')>250
   or item->>'disposition' is null or item->>'disposition' not in ('held','private_candidate')
   or item->'publication_approved' is distinct from 'false'::jsonb
   or jsonb_typeof(item->'reasons') is distinct from 'array' then raise exception 'invalid assessment scope' using errcode='23514'; end if;
  if (item->>'disposition'='held') is distinct from (jsonb_array_length(item->'reasons')>0) then raise exception 'invalid assessment disposition' using errcode='23514'; end if;
 end loop;
 select array_agg(x.value->>'sku' order by x.ordinality),count(*) filter(where x.value->>'disposition'='held')::integer
 into skus,held from jsonb_array_elements(p_assessments) with ordinality x(value,ordinality);
 result:=avuqo_compact_shadow.advance_conversion_checkpoint(p_digest,p_version,p_revision,p_after,p_processed,skus);
 if result->>'status' is distinct from 'committed' then raise exception 'checkpoint advance not committed' using errcode='23514'; end if;
 insert into avuqo_compact_shadow.conversion_page_receipts(digest,normalization_version,revision,first_sku,last_sku,row_count,held_count,assessment_sha256)
 values(p_digest,p_version,p_revision+1,skus[1],skus[n],n,held,encode(sha256(convert_to('pneus-private-assessment-v1'||chr(10)||p_assessments::text,'UTF8')),'hex'));
 return result||jsonb_build_object('held',held,'private_candidates',n-held);
end $$;
revoke all on function avuqo_compact_shadow.commit_private_conversion_page(text,text,integer,text,integer,jsonb) from public,anon,authenticated,service_role;


-- Source: pneus_compact_private_assessment_transport_candidate.sql
-- Git blob: 401ed2f8dd8f685d5da6d258900b51136f691759
-- Review candidate. Private assessment only; no canonical/public writes.
-- Install after private conversion receipts. No direct table grants.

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


-- Source: pneus_private_assessment_audit_candidate.sql
-- Git blob: b76349873c48fcde54ce8470dfb291397f3442fd
-- Review candidate: extend existing run journal, no new scheduled job.

alter table public.awin_private_cron_attempts
 add column pneus_private_assessment jsonb,
 add constraint awin_cron_pneus_assessment_shape check (
 pneus_private_assessment is null or coalesce((
 job_key='catalogue_conversion'
 and jsonb_typeof(pneus_private_assessment)='object'
 and coalesce(pneus_private_assessment->>'status','') in ('disabled','deferred','private_assessment_failed','no_private_assessment_work','advanced','complete','conflict')
 and octet_length(pneus_private_assessment::text)<=1024
 and (pneus_private_assessment - array['status','processed','held','private_candidates','no_direct_publication'])='{}'::jsonb
 and case when pneus_private_assessment->>'status' in ('advanced','complete','conflict','no_private_assessment_work') then
 case when jsonb_typeof(pneus_private_assessment->'processed')='number'
  and jsonb_typeof(pneus_private_assessment->'held')='number'
  and jsonb_typeof(pneus_private_assessment->'private_candidates')='number'
  and (pneus_private_assessment->>'processed') ~ '^(0|[1-9][0-9]{0,2})$'
  and (pneus_private_assessment->>'held') ~ '^(0|[1-9][0-9]{0,2})$'
  and (pneus_private_assessment->>'private_candidates') ~ '^(0|[1-9][0-9]{0,2})$'
  then (pneus_private_assessment->>'processed')::integer <=250
   and (pneus_private_assessment->>'processed')::integer=(pneus_private_assessment->>'held')::integer+(pneus_private_assessment->>'private_candidates')::integer
   and (pneus_private_assessment->>'status' not in ('conflict','no_private_assessment_work') or (pneus_private_assessment->>'processed')::integer=0)
   and (pneus_private_assessment->>'status'<>'advanced' or (pneus_private_assessment->>'processed')::integer>0)
   and pneus_private_assessment->'no_direct_publication'='true'::jsonb
  else false end
 else pneus_private_assessment=jsonb_build_object('status',pneus_private_assessment->>'status') end
 ),false));
-- Existing table access controls unchanged. No raw product evidence stored.


commit;
