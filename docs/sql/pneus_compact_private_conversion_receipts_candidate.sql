-- Review candidate: private assessment receipts, NOT catalogue publication.
-- Requires private reader and conversion checkpoint candidates.
begin;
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
commit;
