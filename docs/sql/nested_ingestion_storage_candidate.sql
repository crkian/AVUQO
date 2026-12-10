-- Review-only extension, not a migration. Install solely in isolated rehearsal.
-- Depends on universal_compact_writer_candidate.sql. No production grants.
begin;
create table avuqo_universal_compact_candidate.nested_values(
 scope text not null check(scope ~ '^[A-Za-z0-9:_-]{1,200}$'),
 version text not null check(version='nested-ingestion-v1'),
 kind text not null check(kind in ('raw_data:permitted_image_gallery','raw_data:catalogue_classification','normalized_data:description','normalized_data:raw')),
 hash text not null check(hash ~ '^[a-f0-9]{64}$'),
 payload jsonb not null check(octet_length(payload::text)<=262144),
 primary key(scope,version,kind,hash)
);
alter table avuqo_universal_compact_candidate.nested_values enable row level security;
create function avuqo_universal_compact_candidate.intern_nested(s text,k text,p jsonb)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare h text; prior jsonb;
begin
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-nested-pg-v1',s,k,p)::text,'UTF8')),'hex');
 insert into avuqo_universal_compact_candidate.nested_values values(s,'nested-ingestion-v1',k,h,p) on conflict do nothing;
 select payload into strict prior from avuqo_universal_compact_candidate.nested_values where scope=s and version='nested-ingestion-v1' and kind=k and hash=h;
 if prior is distinct from p then raise exception 'nested payload collision'; end if;
 return h;
end $$;
create function avuqo_universal_compact_candidate.resolve_nested(s text,k text,h text)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare p jsonb;
begin
 select payload into strict p from avuqo_universal_compact_candidate.nested_values where scope=s and version='nested-ingestion-v1' and kind=k and hash=h;
 if h is distinct from encode(sha256(convert_to(jsonb_build_array('avuqo-nested-pg-v1',s,k,p)::text,'UTF8')),'hex') then raise exception 'nested integrity failure'; end if;
 return p;
end $$;
revoke all on avuqo_universal_compact_candidate.nested_values from public,anon,authenticated,service_role;
revoke all on function avuqo_universal_compact_candidate.intern_nested(text,text,jsonb),avuqo_universal_compact_candidate.resolve_nested(text,text,text) from public,anon,authenticated,service_role;
-- Dedicated nested version uses original row IDs as occurrence identity.
-- PostgreSQL-native hashes are distinct from the offline JS measurement format.
create table avuqo_universal_compact_candidate.nested_refs(
 scope text not null,version text not null check(version='nested-ingestion-v1'),
 digest text not null,identity jsonb not null,kind text not null,hash text not null,
 primary key(scope,version,digest,identity,kind),
 foreign key(scope,version,digest,identity) references avuqo_universal_compact_candidate.members,
 foreign key(scope,version,kind,hash) references avuqo_universal_compact_candidate.nested_values
);
alter table avuqo_universal_compact_candidate.nested_refs enable row level security;
create function avuqo_universal_compact_candidate.append_nested_chunk(s text,d text,q integer,p jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare r jsonb; rest jsonb; refs jsonb; envelopes jsonb:='[]'; k text; h text; path text[]; result jsonb; e jsonb; stored text;
begin
 if jsonb_typeof(p) is distinct from 'array' or octet_length(p::text)>4194304 then raise exception 'invalid nested batch'; end if;
 if jsonb_array_length(p) not between 1 and 250 then raise exception 'invalid nested batch'; end if;
 -- Serialize before interning to prevent races with sealing and exact replay.
 perform 1 from avuqo_universal_compact_candidate.snapshots where scope=s and version='nested-ingestion-v1' and digest=d for update;
 if not found then raise exception 'nested manifest missing'; end if;
 for r in select value from jsonb_array_elements(p) loop
  if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'raw_data') is distinct from 'object' or jsonb_typeof(r->'normalized_data') is distinct from 'object'
   or coalesce(r->>'id','')='' or coalesce(r->>'run_id','')='' or coalesce(r->>'source_record_id','')=''
   or coalesce(r->>'source_id','') !~ '^[A-Za-z0-9_-]{1,100}$'
   or coalesce(r#>>'{normalized_data,merchantExternalId}','') !~ '^[0-9]{1,12}$'
   or coalesce(r#>>'{raw_data,feed_id}','') !~ '^[A-Za-z0-9_-]{1,30}$'
   or s is distinct from ('awin:'||(r->>'source_id')||':'||(r#>>'{normalized_data,merchantExternalId}')||':'||(r#>>'{raw_data,feed_id}')) then raise exception 'nested row scope mismatch'; end if;
  rest:=r; refs:='{}';
  foreach k in array array['raw_data:permitted_image_gallery','raw_data:catalogue_classification','normalized_data:description','normalized_data:raw'] loop
   path:=string_to_array(k,':');
   if r#>path is not null then
    h:=avuqo_universal_compact_candidate.intern_nested(s,k,r#>path);
    refs:=refs||jsonb_build_object(k,h);
    rest:=rest#-path;
   end if;
  end loop;
  envelopes:=envelopes||jsonb_build_array(jsonb_build_object('identity',jsonb_build_object('id',r->>'id'),'content',jsonb_build_object('remainder',rest,'refs',refs),'observation','{}'::jsonb,'receipt',jsonb_build_object('row_hash',encode(sha256(convert_to(r::text,'UTF8')),'hex'))));
 end loop;
 result:=avuqo_universal_compact_candidate.append_chunk(s,'nested-ingestion-v1',d,q,envelopes);
 for e in select value from jsonb_array_elements(envelopes) loop
  for k,h in select key,value from jsonb_each_text(e#>'{content,refs}') loop
   if result->>'reused'='false' then
    insert into avuqo_universal_compact_candidate.nested_refs values(s,'nested-ingestion-v1',d,e->'identity',k,h);
   else
    select x.hash into strict stored from avuqo_universal_compact_candidate.nested_refs x where x.scope=s and x.version='nested-ingestion-v1' and x.digest=d and x.identity=e->'identity' and x.kind=k;
    if stored is distinct from h then raise exception 'nested reference conflict'; end if;
   end if;
  end loop;
 end loop;
 return result;
end $$;
create function avuqo_universal_compact_candidate.restore_nested_page(s text,d text,after_identity jsonb,page_size integer)
returns setof jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare e jsonb; r jsonb; k text; h text; stored text; path text[]; n bigint;
begin
 for e in select * from avuqo_universal_compact_candidate.restore_page(s,'nested-ingestion-v1',d,after_identity,page_size) loop
  r:=e#>'{content,remainder}';
  if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(e#>'{content,refs}') is distinct from 'object' or r->>'id' is distinct from e#>>'{identity,id}' then raise exception 'invalid nested envelope'; end if;
  select count(*) into n from avuqo_universal_compact_candidate.nested_refs x where x.scope=s and x.version='nested-ingestion-v1' and x.digest=d and x.identity=e->'identity';
  if n<>(select count(*) from jsonb_each(e#>'{content,refs}')) then raise exception 'nested reference count mismatch'; end if;
  for k,h in select key,value from jsonb_each_text(e#>'{content,refs}') loop
   path:=string_to_array(k,':');
   select x.hash into strict stored from avuqo_universal_compact_candidate.nested_refs x where x.scope=s and x.version='nested-ingestion-v1' and x.digest=d and x.identity=e->'identity' and x.kind=k;
   if stored is distinct from h or r#>path is not null then raise exception 'nested reference conflict'; end if;
   r:=jsonb_set(r,path,avuqo_universal_compact_candidate.resolve_nested(s,k,h),true);
  end loop;
  if e#>>'{receipt,row_hash}' is distinct from encode(sha256(convert_to(r::text,'UTF8')),'hex') then raise exception 'nested row integrity failure'; end if;
  return next r;
 end loop;
end $$;
revoke all on avuqo_universal_compact_candidate.nested_refs from public,anon,authenticated,service_role;
revoke all on function avuqo_universal_compact_candidate.append_nested_chunk(text,text,integer,jsonb),avuqo_universal_compact_candidate.restore_nested_page(text,text,jsonb,integer) from public,anon,authenticated,service_role;
commit;
