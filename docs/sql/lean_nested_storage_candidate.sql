-- Review-only lean scoped candidate. NOT a migration, no production grants.
begin;
create schema avuqo_lean_candidate;
revoke all on schema avuqo_lean_candidate from public,anon,authenticated,service_role;
create table avuqo_lean_candidate.scopes(
 id bigint generated always as identity primary key,
 source_id text not null check(source_id ~ '^[A-Za-z0-9_-]{1,100}$'),
 merchant text not null check(merchant ~ '^[0-9]{1,12}$'),
 feed text not null check(feed ~ '^[A-Za-z0-9_-]{1,30}$'),
 unique(source_id,merchant,feed)
);
create table avuqo_lean_candidate.snapshots(
 id bigint generated always as identity primary key,
 scope_id bigint not null references avuqo_lean_candidate.scopes,
 digest bytea not null check(octet_length(digest)=32),
 normalized_digest bytea not null check(octet_length(normalized_digest)=32),
 expected_rows integer not null check(expected_rows between 1 and 1000000),
 observed_at timestamptz not null,
 committed_rows integer not null default 0 check(committed_rows between 0 and expected_rows),
 next_sequence integer not null default 0 check(next_sequence>=0),
 sealed boolean not null default false check(not sealed or committed_rows=expected_rows),
 unique(scope_id,digest),unique(id,scope_id)
);
create table avuqo_lean_candidate.payloads(
 scope_id bigint not null references avuqo_lean_candidate.scopes,
 kind smallint not null check(kind between 1 and 4),
 hash bytea not null check(octet_length(hash)=32),
 payload jsonb not null check(octet_length(payload::text)<=262144),
 primary key(scope_id,kind,hash)
);
create table avuqo_lean_candidate.members(
 snapshot_id bigint not null,scope_id bigint not null,
 row_id text not null check(octet_length(row_id) between 1 and 256),
 remainder jsonb not null check(jsonb_typeof(remainder)='object' and octet_length(remainder::text)<=262144),
 row_hash bytea not null check(octet_length(row_hash)=32),
 gallery bytea,classification bytea,description bytea,nested_raw bytea,
 gallery_kind smallint generated always as (1::smallint) stored,
 classification_kind smallint generated always as (2::smallint) stored,
 description_kind smallint generated always as (3::smallint) stored,
 raw_kind smallint generated always as (4::smallint) stored,
 primary key(snapshot_id,row_id),
 foreign key(snapshot_id,scope_id) references avuqo_lean_candidate.snapshots(id,scope_id),
 foreign key(scope_id,gallery_kind,gallery) references avuqo_lean_candidate.payloads,
 foreign key(scope_id,classification_kind,classification) references avuqo_lean_candidate.payloads,
 foreign key(scope_id,description_kind,description) references avuqo_lean_candidate.payloads,
 foreign key(scope_id,raw_kind,nested_raw) references avuqo_lean_candidate.payloads
);
create table avuqo_lean_candidate.chunks(
 snapshot_id bigint not null references avuqo_lean_candidate.snapshots,
 sequence integer not null check(sequence>=0),
 hash bytea not null check(octet_length(hash)=32),
 rows integer not null check(rows between 1 and 250),
 primary key(snapshot_id,sequence)
);
alter table avuqo_lean_candidate.scopes enable row level security;
alter table avuqo_lean_candidate.snapshots enable row level security;
alter table avuqo_lean_candidate.payloads enable row level security;
alter table avuqo_lean_candidate.members enable row level security;
alter table avuqo_lean_candidate.chunks enable row level security;
create function avuqo_lean_candidate.intern(s bigint,k smallint,p jsonb)
returns bytea language plpgsql security invoker set search_path=pg_catalog as $$
declare h bytea; prior jsonb;
begin
 if p is null then return null; end if;
 h:=sha256(convert_to(jsonb_build_array('avuqo-lean-pg-v1',s,k,p)::text,'UTF8'));
 insert into avuqo_lean_candidate.payloads values(s,k,h,p) on conflict do nothing;
 select payload into strict prior from avuqo_lean_candidate.payloads where scope_id=s and kind=k and hash=h;
 if prior is distinct from p then raise exception 'lean hash collision'; end if;
 return h;
end $$;
create function avuqo_lean_candidate.resolve(s bigint,k smallint,h bytea)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare p jsonb;
begin
 if h is null then return null; end if;
 select payload into strict p from avuqo_lean_candidate.payloads where scope_id=s and kind=k and hash=h;
 if h is distinct from sha256(convert_to(jsonb_build_array('avuqo-lean-pg-v1',s,k,p)::text,'UTF8')) then raise exception 'lean payload integrity failure'; end if;
 return p;
end $$;
create function avuqo_lean_candidate.begin_snapshot(s bigint,d bytea,nd bytea,n integer,t timestamptz)
returns bigint language plpgsql security invoker set search_path=pg_catalog as $$
declare m avuqo_lean_candidate.snapshots%rowtype;
begin
 if t is null or t>now()+interval '5 minutes' then raise exception 'invalid observation time'; end if;
 insert into avuqo_lean_candidate.snapshots(scope_id,digest,normalized_digest,expected_rows,observed_at)
 values(s,d,nd,n,t) on conflict(scope_id,digest) do nothing;
 select * into strict m from avuqo_lean_candidate.snapshots where scope_id=s and digest=d for update;
 if m.normalized_digest is distinct from nd or m.expected_rows is distinct from n or m.observed_at is distinct from t then raise exception 'lean manifest conflict'; end if;
 return m.id;
end $$;
create function avuqo_lean_candidate.append_chunk(s bigint,b bigint,q integer,p jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare m avuqo_lean_candidate.snapshots%rowtype; sc avuqo_lean_candidate.scopes%rowtype; c avuqo_lean_candidate.chunks%rowtype; r jsonb; n integer; h bytea;
begin
 select * into strict m from avuqo_lean_candidate.snapshots where id=b and scope_id=s for update;
 select * into strict sc from avuqo_lean_candidate.scopes where id=s;
 if q is null or q<0 or jsonb_typeof(p) is distinct from 'array' or octet_length(p::text)>4194304 then raise exception 'invalid lean batch'; end if;
 n:=jsonb_array_length(p);
 if n not between 1 and 250 then raise exception 'invalid lean batch'; end if;
 h:=sha256(convert_to(jsonb_build_array('avuqo-lean-archive-chunk-v1',s,q,p)::text,'UTF8'));
 select * into c from avuqo_lean_candidate.chunks where snapshot_id=b and sequence=q;
 if found then
  if c.hash is distinct from h or c.rows is distinct from n then raise exception 'lean receipt conflict'; end if;
  return true;
 end if;
 if m.sealed or q<>m.next_sequence or m.committed_rows+n>m.expected_rows then raise exception 'lean checkpoint mismatch'; end if;
 for r in select value from jsonb_array_elements(p) loop
  if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'raw_data') is distinct from 'object' or jsonb_typeof(r->'normalized_data') is distinct from 'object'
   or jsonb_typeof(r->'id') is distinct from 'string' or coalesce(r->>'id','')=''
   or jsonb_typeof(r->'run_id') is distinct from 'string' or coalesce(r->>'run_id','')=''
   or jsonb_typeof(r->'source_record_id') is distinct from 'string' or coalesce(r->>'source_record_id','')=''
   or r->'source_id' is distinct from to_jsonb(sc.source_id)
   or r#>'{normalized_data,merchantExternalId}' is distinct from to_jsonb(sc.merchant)
   or r#>'{raw_data,feed_id}' is distinct from to_jsonb(sc.feed) then raise exception 'lean row scope mismatch'; end if;
  insert into avuqo_lean_candidate.members(snapshot_id,scope_id,row_id,remainder,row_hash,gallery,classification,description,nested_raw)
  values(b,s,r->>'id',r#-'{raw_data,permitted_image_gallery}'#-'{raw_data,catalogue_classification}'#-'{normalized_data,description}'#-'{normalized_data,raw}',sha256(convert_to(r::text,'UTF8')),
   avuqo_lean_candidate.intern(s,1::smallint,r#>'{raw_data,permitted_image_gallery}'),
   avuqo_lean_candidate.intern(s,2::smallint,r#>'{raw_data,catalogue_classification}'),
   avuqo_lean_candidate.intern(s,3::smallint,r#>'{normalized_data,description}'),
   avuqo_lean_candidate.intern(s,4::smallint,r#>'{normalized_data,raw}'));
 end loop;
 insert into avuqo_lean_candidate.chunks values(b,q,h,n);
 update avuqo_lean_candidate.snapshots set committed_rows=m.committed_rows+n,next_sequence=q+1 where id=b;
 return false;
end $$;
create function avuqo_lean_candidate.rebuild(m avuqo_lean_candidate.members)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare r jsonb:=m.remainder;
begin
 if m.gallery is not null then r:=jsonb_set(r,'{raw_data,permitted_image_gallery}',avuqo_lean_candidate.resolve(m.scope_id,1::smallint,m.gallery)); end if;
 if m.classification is not null then r:=jsonb_set(r,'{raw_data,catalogue_classification}',avuqo_lean_candidate.resolve(m.scope_id,2::smallint,m.classification)); end if;
 if m.description is not null then r:=jsonb_set(r,'{normalized_data,description}',avuqo_lean_candidate.resolve(m.scope_id,3::smallint,m.description)); end if;
 if m.nested_raw is not null then r:=jsonb_set(r,'{normalized_data,raw}',avuqo_lean_candidate.resolve(m.scope_id,4::smallint,m.nested_raw)); end if;
 if r->>'id' is distinct from m.row_id or m.row_hash is distinct from sha256(convert_to(r::text,'UTF8')) then raise exception 'lean row integrity failure'; end if;
 return r;
end $$;
create function avuqo_lean_candidate.seal_snapshot(s bigint,b bigint)
returns integer language plpgsql security invoker set search_path=pg_catalog as $$
declare m avuqo_lean_candidate.snapshots%rowtype; n bigint; c bigint; total bigint; last_seq integer;
begin
 select * into strict m from avuqo_lean_candidate.snapshots where id=b and scope_id=s for update;
 select count(*) into n from avuqo_lean_candidate.members where snapshot_id=b;
 select count(*),coalesce(sum(rows),0),max(sequence) into c,total,last_seq from avuqo_lean_candidate.chunks where snapshot_id=b;
 if n<>m.expected_rows or n<>m.committed_rows or total<>n or c<>m.next_sequence or last_seq is distinct from m.next_sequence-1 then raise exception 'lean incomplete snapshot'; end if;
 perform avuqo_lean_candidate.rebuild(x) from avuqo_lean_candidate.members x where x.snapshot_id=b;
 update avuqo_lean_candidate.snapshots set sealed=true where id=b;
 return m.expected_rows;
end $$;
create function avuqo_lean_candidate.restore_page(s bigint,b bigint,after_id text,page_size integer)
returns setof jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
begin
 if page_size is null or page_size not between 1 and 250 then raise exception 'invalid lean recovery page'; end if;
 if not exists(select 1 from avuqo_lean_candidate.snapshots where id=b and scope_id=s and sealed) then raise exception 'lean sealed snapshot required'; end if;
 return query select avuqo_lean_candidate.rebuild(x) from avuqo_lean_candidate.members x where x.snapshot_id=b and x.scope_id=s and (after_id is null or x.row_id>after_id) order by x.row_id limit page_size;
end $$;
revoke all on all tables in schema avuqo_lean_candidate from public,anon,authenticated,service_role;
revoke all on all sequences in schema avuqo_lean_candidate from public,anon,authenticated,service_role;
revoke all on all functions in schema avuqo_lean_candidate from public,anon,authenticated,service_role;
commit;
