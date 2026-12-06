-- Review-only candidate. Not a migration, not installed.
-- DBA-only transactional rehearsal; no application grants or public RPC.
-- Existing source authorization and exact archive verification must be bound
-- before any service transport is enabled. No legacy writes/deletes here.
begin;
create schema avuqo_universal_compact_candidate;
revoke all on schema avuqo_universal_compact_candidate from public,anon,authenticated,service_role;
create table avuqo_universal_compact_candidate.snapshots (
 scope text not null check(scope ~ '^[A-Za-z0-9:_-]{1,200}$'),
 version text not null check(version ~ '^[A-Za-z0-9:_-]{1,200}$'),
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 normalized_digest text not null check(normalized_digest ~ '^[a-f0-9]{64}
 observed_at timestamptz not null,
 committed_rows integer not null default 0 check(committed_rows between 0 and expected_rows),
 next_sequence integer not null default 0 check(next_sequence>=0),
 sealed boolean not null default false check(not sealed or committed_rows=expected_rows),
 primary key(scope,version,digest)
);
create table avuqo_universal_compact_candidate.payloads (
 scope text not null, version text not null,
 kind text not null check(kind in ('content','observation')),
 hash text not null check(hash ~ '^[a-f0-9]{64}$'),
 payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=262144),
 primary key(scope,version,kind,hash)
);
create table avuqo_universal_compact_candidate.members (
 scope text not null, version text not null,digest text not null,
 identity jsonb not null check(jsonb_typeof(identity)='object' and identity<>'{}'::jsonb and octet_length(identity::text)<=1024),
 content_hash text not null, observation_hash text not null,
 content_kind text generated always as ('content') stored,
 observation_kind text generated always as ('observation') stored,
 receipt jsonb not null check(jsonb_typeof(receipt)='object' and octet_length(receipt::text)<=262144),
 primary key(scope,version,digest,identity),
 foreign key(scope,version,digest) references avuqo_universal_compact_candidate.snapshots,
 foreign key(scope,version,content_kind,content_hash) references avuqo_universal_compact_candidate.payloads,
 foreign key(scope,version,observation_kind,observation_hash) references avuqo_universal_compact_candidate.payloads
);
create table avuqo_universal_compact_candidate.chunks (
 scope text not null, version text not null,digest text not null,
 sequence integer not null check(sequence>=0),
 batch_hash text not null check(batch_hash ~ '^[a-f0-9]{64}$'),
 rows integer not null check(rows between 1 and 250),
 primary key(scope,version,digest,sequence),
 foreign key(scope,version,digest) references avuqo_universal_compact_candidate.snapshots
);
alter table avuqo_universal_compact_candidate.snapshots enable row level security;
alter table avuqo_universal_compact_candidate.payloads enable row level security;
alter table avuqo_universal_compact_candidate.members enable row level security;
alter table avuqo_universal_compact_candidate.chunks enable row level security;
create function avuqo_universal_compact_candidate.begin_snapshot(s text,v text,d text,nd text,n integer,t timestamptz)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare existing avuqo_universal_compact_candidate.snapshots%rowtype;
begin
 if t is null or t>now()+interval '5 minutes' then raise exception 'invalid observation time'; end if;
 insert into avuqo_universal_compact_candidate.snapshots(scope,version,digest,normalized_digest,expected_rows,observed_at)
 values(s,v,d,nd,n,t) on conflict do nothing;
 if found then return true; end if;
 select * into strict existing from avuqo_universal_compact_candidate.snapshots
 where scope=s and version=v and digest=d for update;
 if existing.normalized_digest is distinct from nd or existing.expected_rows is distinct from n or existing.observed_at is distinct from t then raise exception 'manifest conflict'; end if;
 return false;
end $$;
create function avuqo_universal_compact_candidate.checkpoint(s text,v text,d text)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $
 select to_jsonb(m) from avuqo_universal_compact_candidate.snapshots m
 where m.scope=s and m.version=v and m.digest=d
$;
-- DB-native digest format intentionally independent of JS canonical hashes.
create function avuqo_universal_compact_candidate.intern(s text,v text,k text,p jsonb)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare h text; previous jsonb;
begin
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-universal-pg-v1',s,v,k,p)::text,'UTF8')),'hex');
 insert into avuqo_universal_compact_candidate.payloads(scope,version,kind,hash,payload)
 values(s,v,k,h,p) on conflict do nothing;
 select payload into strict previous from avuqo_universal_compact_candidate.payloads where scope=s and version=v and kind=k and hash=h;
 if previous is distinct from p then raise exception 'payload collision'; end if;
 return h;
end $$;
create function avuqo_universal_compact_candidate.append_chunk(s text,v text,d text,q integer,p jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare m avuqo_universal_compact_candidate.snapshots%rowtype; c avuqo_universal_compact_candidate.chunks%rowtype; h text; n integer; r jsonb; ch text; oh text;
begin
 select * into strict m from avuqo_universal_compact_candidate.snapshots where scope=s and version=v and digest=d for update;
 if q is null or q<0 or jsonb_typeof(p) is distinct from 'array' or octet_length(p::text)>4194304 then raise exception 'invalid batch'; end if;
 n:=jsonb_array_length(p);
 if n not between 1 and 250 then raise exception 'invalid batch size'; end if;
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-universal-chunk-v1',s,v,d,q,p)::text,'UTF8')),'hex');
 select * into c from avuqo_universal_compact_candidate.chunks where scope=s and version=v and digest=d and sequence=q;
 if found then
  if c.batch_hash is distinct from h or c.rows is distinct from n then raise exception 'receipt conflict'; end if;
  return jsonb_build_object('sequence',q,'rows',n,'reused',true);
 end if;
 if m.sealed or q<>m.next_sequence or m.committed_rows+n>m.expected_rows then raise exception 'checkpoint mismatch'; end if;
 for r in select value from jsonb_array_elements(p) loop
  if jsonb_typeof(r) is distinct from 'object' or not (r ?& array['identity','content','observation','receipt']) or r-array['identity','content','observation','receipt']<>'{}'::jsonb then raise exception 'invalid record envelope'; end if;
  if jsonb_typeof(r->'identity') is distinct from 'object' then raise exception 'invalid identity'; end if;
  if exists(select 1 from jsonb_each(r->'identity') as i where jsonb_typeof(i.value)<>'string' or btrim(i.value#>>'{}')='') then raise exception 'invalid identity'; end if;
  ch:=avuqo_universal_compact_candidate.intern(s,v,'content',r->'content');
  oh:=avuqo_universal_compact_candidate.intern(s,v,'observation',r->'observation');
  insert into avuqo_universal_compact_candidate.members(scope,version,digest,identity,content_hash,observation_hash,receipt)
  values(s,v,d,r->'identity',ch,oh,r->'receipt');
 end loop;
 insert into avuqo_universal_compact_candidate.chunks values(s,v,d,q,h,n);
 update avuqo_universal_compact_candidate.snapshots set committed_rows=m.committed_rows+n,next_sequence=q+1 where scope=s and version=v and digest=d;
 return jsonb_build_object('sequence',q,'rows',n,'reused',false);
end $$;
create function avuqo_universal_compact_candidate.seal_snapshot(s text,v text,d text)
returns integer language plpgsql security invoker set search_path=pg_catalog as $$
declare m avuqo_universal_compact_candidate.snapshots%rowtype; n bigint; c bigint; total bigint; last_seq integer;
begin
 select * into strict m from avuqo_universal_compact_candidate.snapshots where scope=s and version=v and digest=d for update;
 select count(*) into n from avuqo_universal_compact_candidate.members where scope=s and version=v and digest=d;
 select count(*),coalesce(sum(rows),0),max(sequence) into c,total,last_seq from avuqo_universal_compact_candidate.chunks where scope=s and version=v and digest=d;
 if n<>m.expected_rows or total<>n or m.committed_rows<>n or c<>m.next_sequence or last_seq is distinct from m.next_sequence-1 then raise exception 'incomplete snapshot'; end if;
 update avuqo_universal_compact_candidate.snapshots set sealed=true where scope=s and version=v and digest=d;
 return m.expected_rows;
end $$;
revoke all on all tables in schema avuqo_universal_compact_candidate from public,anon,authenticated,service_role;
revoke all on all functions in schema avuqo_universal_compact_candidate from public,anon,authenticated,service_role;
commit;
),
 expected_rows integer not null check(expected_rows between 1 and 1000000),
 observed_at timestamptz not null,
 committed_rows integer not null default 0 check(committed_rows between 0 and expected_rows),
 next_sequence integer not null default 0 check(next_sequence>=0),
 sealed boolean not null default false check(not sealed or committed_rows=expected_rows),
 primary key(scope,version,digest)
);
create table avuqo_universal_compact_candidate.payloads (
 scope text not null, version text not null,
 kind text not null check(kind in ('content','observation')),
 hash text not null check(hash ~ '^[a-f0-9]{64}$'),
 payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=262144),
 primary key(scope,version,kind,hash)
);
create table avuqo_universal_compact_candidate.members (
 scope text not null, version text not null,digest text not null,
 identity jsonb not null check(jsonb_typeof(identity)='object' and identity<>'{}'::jsonb and octet_length(identity::text)<=1024),
 content_hash text not null, observation_hash text not null,
 content_kind text generated always as ('content') stored,
 observation_kind text generated always as ('observation') stored,
 receipt jsonb not null check(jsonb_typeof(receipt)='object' and octet_length(receipt::text)<=262144),
 primary key(scope,version,digest,identity),
 foreign key(scope,version,digest) references avuqo_universal_compact_candidate.snapshots,
 foreign key(scope,version,content_kind,content_hash) references avuqo_universal_compact_candidate.payloads,
 foreign key(scope,version,observation_kind,observation_hash) references avuqo_universal_compact_candidate.payloads
);
create table avuqo_universal_compact_candidate.chunks (
 scope text not null, version text not null,digest text not null,
 sequence integer not null check(sequence>=0),
 batch_hash text not null check(batch_hash ~ '^[a-f0-9]{64}$'),
 rows integer not null check(rows between 1 and 250),
 primary key(scope,version,digest,sequence),
 foreign key(scope,version,digest) references avuqo_universal_compact_candidate.snapshots
);
alter table avuqo_universal_compact_candidate.snapshots enable row level security;
alter table avuqo_universal_compact_candidate.payloads enable row level security;
alter table avuqo_universal_compact_candidate.members enable row level security;
alter table avuqo_universal_compact_candidate.chunks enable row level security;
create function avuqo_universal_compact_candidate.begin_snapshot(s text,v text,d text,n integer,t timestamptz)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare existing avuqo_universal_compact_candidate.snapshots%rowtype;
begin
 if t is null or t>now()+interval '5 minutes' then raise exception 'invalid observation time'; end if;
 insert into avuqo_universal_compact_candidate.snapshots(scope,version,digest,expected_rows,observed_at)
 values(s,v,d,n,t) on conflict do nothing;
 if found then return true; end if;
 select * into strict existing from avuqo_universal_compact_candidate.snapshots
 where scope=s and version=v and digest=d for update;
 if existing.expected_rows is distinct from n or existing.observed_at is distinct from t then raise exception 'manifest conflict'; end if;
 return false;
end $$;
-- DB-native digest format intentionally independent of JS canonical hashes.
create function avuqo_universal_compact_candidate.intern(s text,v text,k text,p jsonb)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare h text; previous jsonb;
begin
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-universal-pg-v1',s,v,k,p)::text,'UTF8')),'hex');
 insert into avuqo_universal_compact_candidate.payloads(scope,version,kind,hash,payload)
 values(s,v,k,h,p) on conflict do nothing;
 select payload into strict previous from avuqo_universal_compact_candidate.payloads where scope=s and version=v and kind=k and hash=h;
 if previous is distinct from p then raise exception 'payload collision'; end if;
 return h;
end $$;
create function avuqo_universal_compact_candidate.append_chunk(s text,v text,d text,q integer,p jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare m avuqo_universal_compact_candidate.snapshots%rowtype; c avuqo_universal_compact_candidate.chunks%rowtype; h text; n integer; r jsonb; ch text; oh text;
begin
 select * into strict m from avuqo_universal_compact_candidate.snapshots where scope=s and version=v and digest=d for update;
 if q is null or q<0 or jsonb_typeof(p) is distinct from 'array' or octet_length(p::text)>4194304 then raise exception 'invalid batch'; end if;
 n:=jsonb_array_length(p);
 if n not between 1 and 250 then raise exception 'invalid batch size'; end if;
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-universal-chunk-v1',s,v,d,q,p)::text,'UTF8')),'hex');
 select * into c from avuqo_universal_compact_candidate.chunks where scope=s and version=v and digest=d and sequence=q;
 if found then
  if c.batch_hash is distinct from h or c.rows is distinct from n then raise exception 'receipt conflict'; end if;
  return jsonb_build_object('sequence',q,'rows',n,'reused',true);
 end if;
 if m.sealed or q<>m.next_sequence or m.committed_rows+n>m.expected_rows then raise exception 'checkpoint mismatch'; end if;
 for r in select value from jsonb_array_elements(p) loop
  if jsonb_typeof(r) is distinct from 'object' or not (r ?& array['identity','content','observation','receipt']) or r-array['identity','content','observation','receipt']<>'{}'::jsonb then raise exception 'invalid record envelope'; end if;
  if jsonb_typeof(r->'identity') is distinct from 'object' then raise exception 'invalid identity'; end if;
  if exists(select 1 from jsonb_each(r->'identity') as i where jsonb_typeof(i.value)<>'string' or btrim(i.value#>>'{}')='') then raise exception 'invalid identity'; end if;
  ch:=avuqo_universal_compact_candidate.intern(s,v,'content',r->'content');
  oh:=avuqo_universal_compact_candidate.intern(s,v,'observation',r->'observation');
  insert into avuqo_universal_compact_candidate.members(scope,version,digest,identity,content_hash,observation_hash,receipt)
  values(s,v,d,r->'identity',ch,oh,r->'receipt');
 end loop;
 insert into avuqo_universal_compact_candidate.chunks values(s,v,d,q,h,n);
 update avuqo_universal_compact_candidate.snapshots set committed_rows=m.committed_rows+n,next_sequence=q+1 where scope=s and version=v and digest=d;
 return jsonb_build_object('sequence',q,'rows',n,'reused',false);
end $$;
create function avuqo_universal_compact_candidate.seal_snapshot(s text,v text,d text)
returns integer language plpgsql security invoker set search_path=pg_catalog as $$
declare m avuqo_universal_compact_candidate.snapshots%rowtype; n bigint; c bigint; total bigint; last_seq integer;
begin
 select * into strict m from avuqo_universal_compact_candidate.snapshots where scope=s and version=v and digest=d for update;
 select count(*) into n from avuqo_universal_compact_candidate.members where scope=s and version=v and digest=d;
 select count(*),coalesce(sum(rows),0),max(sequence) into c,total,last_seq from avuqo_universal_compact_candidate.chunks where scope=s and version=v and digest=d;
 if n<>m.expected_rows or total<>n or m.committed_rows<>n or c<>m.next_sequence or last_seq is distinct from m.next_sequence-1 then raise exception 'incomplete snapshot'; end if;
 update avuqo_universal_compact_candidate.snapshots set sealed=true where scope=s and version=v and digest=d;
 return m.expected_rows;
end $$;
revoke all on all tables in schema avuqo_universal_compact_candidate from public,anon,authenticated,service_role;
revoke all on all functions in schema avuqo_universal_compact_candidate from public,anon,authenticated,service_role;
commit;
