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
commit;
