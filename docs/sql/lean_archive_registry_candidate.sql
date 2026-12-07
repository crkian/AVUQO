-- Review-only trusted registry. No service grants, public RPC or production install.
-- Metadata represents independently verified archive evidence; this SQL does not
-- download objects or establish raw-to-normalized provenance by itself.
begin;
create table avuqo_lean_candidate.archives(
 id bigint generated always as identity primary key,
 scope_id bigint not null references avuqo_lean_candidate.scopes,
 raw_digest bytea not null check(octet_length(raw_digest)=32),
 normalized_digest bytea not null check(octet_length(normalized_digest)=32),
 raw_object_key text not null check(octet_length(raw_object_key) between 1 and 512),
 normalized_object_key text not null check(octet_length(normalized_object_key) between 1 and 512),
 version text not null check(version='lean-ingestion-v1'),
 expected_rows integer not null check(expected_rows between 1 and 25000),
 verified_at timestamptz not null,
 observed_at timestamptz not null,
 unique(scope_id,normalized_digest),
 unique(id,scope_id)
);
create table avuqo_lean_candidate.archive_chunks(
 archive_id bigint not null references avuqo_lean_candidate.archives,
 sequence integer not null check(sequence>=0),
 rows integer not null check(rows between 1 and 250),
 hash bytea not null check(octet_length(hash)=32),
 primary key(archive_id,sequence)
);
create table avuqo_lean_candidate.archive_snapshots(
 archive_id bigint primary key references avuqo_lean_candidate.archives,
 scope_id bigint not null,
 snapshot_id bigint not null unique,
 foreign key(archive_id,scope_id) references avuqo_lean_candidate.archives(id,scope_id),
 foreign key(snapshot_id,scope_id) references avuqo_lean_candidate.snapshots(id,scope_id)
);
alter table avuqo_lean_candidate.archives enable row level security;
alter table avuqo_lean_candidate.archive_chunks enable row level security;
alter table avuqo_lean_candidate.archive_snapshots enable row level security;
create function avuqo_lean_candidate.deny_archive_change()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin raise exception 'immutable archive evidence'; end $$;
create trigger archive_immutable before update or delete on avuqo_lean_candidate.archives for each row execute function avuqo_lean_candidate.deny_archive_change();
create trigger archive_chunk_immutable before update or delete on avuqo_lean_candidate.archive_chunks for each row execute function avuqo_lean_candidate.deny_archive_change();
create trigger archive_snapshot_immutable before update or delete on avuqo_lean_candidate.archive_snapshots for each row execute function avuqo_lean_candidate.deny_archive_change();
-- Freeze expected chunk membership once a snapshot is bound, serialize with begin.
create function avuqo_lean_candidate.freeze_bound_archive_chunks()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin
 perform 1 from avuqo_lean_candidate.archives where id=new.archive_id for update;
 if exists(select 1 from avuqo_lean_candidate.archive_snapshots where archive_id=new.archive_id) then raise exception 'archive already bound'; end if;
 return new;
end $$;
create trigger freeze_bound_archive_chunks before insert on avuqo_lean_candidate.archive_chunks for each row execute function avuqo_lean_candidate.freeze_bound_archive_chunks();
-- Native chunk digest is intentionally separate from normalized NDJSON hash.
create function avuqo_lean_candidate.archive_chunk_hash(s bigint,q integer,p jsonb)
returns bytea language sql immutable strict security invoker set search_path=pg_catalog as $$
 select sha256(convert_to(jsonb_build_array('avuqo-lean-archive-chunk-v1',s,q,p)::text,'UTF8'))
$$;
create function avuqo_lean_candidate.begin_archived_snapshot(a bigint)
returns bigint language plpgsql security invoker set search_path=pg_catalog as $$
declare m avuqo_lean_candidate.archives%rowtype; sc avuqo_lean_candidate.scopes%rowtype; b bigint; n bigint; c bigint; last_seq integer; bound bigint;
begin
 select * into strict m from avuqo_lean_candidate.archives where id=a for update;
 select * into strict sc from avuqo_lean_candidate.scopes where id=m.scope_id;
 if m.verified_at>now()+interval '5 minutes' or m.observed_at>m.verified_at or
 m.normalized_object_key is distinct from ('lean-ingestion-v1/'||sc.source_id||'/'||sc.merchant||'/'||sc.feed||'/'||encode(m.normalized_digest,'hex')||'.ndjson') then raise exception 'archive manifest binding invalid'; end if;
 select coalesce(sum(rows),0),count(*),max(sequence) into n,c,last_seq from avuqo_lean_candidate.archive_chunks where archive_id=a;
 if n<>m.expected_rows or c<1 or last_seq is distinct from c-1 then raise exception 'archive chunks incomplete'; end if;
 select snapshot_id into bound from avuqo_lean_candidate.archive_snapshots where archive_id=a;
 if found then return bound; end if;
 if exists(select 1 from avuqo_lean_candidate.snapshots where scope_id=m.scope_id and digest=m.normalized_digest) then raise exception 'unbound snapshot exists'; end if;
 b:=avuqo_lean_candidate.begin_snapshot(m.scope_id,m.normalized_digest,m.normalized_digest,m.expected_rows,m.observed_at);
 insert into avuqo_lean_candidate.archive_snapshots values(a,m.scope_id,b);
 return b;
end $$;
create function avuqo_lean_candidate.append_archived_chunk(a bigint,q integer,p jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare binding avuqo_lean_candidate.archive_snapshots%rowtype; expected avuqo_lean_candidate.archive_chunks%rowtype;
begin
 select * into strict binding from avuqo_lean_candidate.archive_snapshots where archive_id=a;
 select * into strict expected from avuqo_lean_candidate.archive_chunks where archive_id=a and sequence=q;
 if jsonb_typeof(p) is distinct from 'array' or octet_length(p::text)>4194304 then raise exception 'archive batch invalid'; end if;
 if jsonb_array_length(p)<>expected.rows or expected.hash is distinct from avuqo_lean_candidate.archive_chunk_hash(binding.scope_id,q,p) then raise exception 'archive chunk mismatch'; end if;
 return avuqo_lean_candidate.append_chunk(binding.scope_id,binding.snapshot_id,q,p);
end $$;
create function avuqo_lean_candidate.seal_archived_snapshot(a bigint)
returns integer language plpgsql security invoker set search_path=pg_catalog as $$
declare binding avuqo_lean_candidate.archive_snapshots%rowtype; n bigint; bad bigint;
begin
 select * into strict binding from avuqo_lean_candidate.archive_snapshots where archive_id=a;
 perform 1 from avuqo_lean_candidate.snapshots where id=binding.snapshot_id for update;
 -- Recheck exact chunk coverage; append_archived_chunk verifies expected content.
 select count(*),count(*) filter(where x.sequence is null or y.sequence is null or x.rows<>y.rows or x.hash is distinct from y.hash)
 into n,bad
 from (select sequence,rows,hash from avuqo_lean_candidate.archive_chunks where archive_id=a) x
 full join (select sequence,rows,hash from avuqo_lean_candidate.chunks where snapshot_id=binding.snapshot_id) y using(sequence);
 if n<1 or bad<>0 then raise exception 'archive chunk coverage mismatch'; end if;
 return avuqo_lean_candidate.seal_snapshot(binding.scope_id,binding.snapshot_id);
end $$;
-- Guard the underlying journal as well as the archive-specific entry point.
-- A generic append to a bound snapshot must have the registered receipt.
create function avuqo_lean_candidate.guard_archived_journal()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
declare a bigint; e avuqo_lean_candidate.archive_chunks%rowtype;
begin
 select archive_id into a from avuqo_lean_candidate.archive_snapshots where snapshot_id=new.snapshot_id;
 if not found then return new; end if;
 if tg_op<>'INSERT' then raise exception 'immutable archived journal'; end if;
 select * into e from avuqo_lean_candidate.archive_chunks where archive_id=a and sequence=new.sequence;
 if not found or e.rows is distinct from new.rows or e.hash is distinct from new.hash then raise exception 'archive journal mismatch'; end if;
 return new;
end $$;
create trigger guard_archive_journal_insert before insert or update on avuqo_lean_candidate.chunks for each row execute function avuqo_lean_candidate.guard_archived_journal();
create function avuqo_lean_candidate.guard_archived_seal()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
declare a bigint; bad bigint;
begin
 if not new.sealed then return new; end if;
 select archive_id into a from avuqo_lean_candidate.archive_snapshots where snapshot_id=new.id;
 if not found then return new; end if;
 select count(*) into bad
 from (select sequence,rows,hash from avuqo_lean_candidate.archive_chunks where archive_id=a) x
 full join (select sequence,rows,hash from avuqo_lean_candidate.chunks where snapshot_id=new.id) y using(sequence)
 where x.sequence is null or y.sequence is null or x.rows is distinct from y.rows or x.hash is distinct from y.hash;
 if bad<>0 then raise exception 'archive seal journal mismatch'; end if;
 return new;
end $$;
create trigger guard_archive_seal before update of sealed on avuqo_lean_candidate.snapshots for each row execute function avuqo_lean_candidate.guard_archived_seal();
revoke all on all tables in schema avuqo_lean_candidate from public,anon,authenticated,service_role;
revoke all on all sequences in schema avuqo_lean_candidate from public,anon,authenticated,service_role;
revoke all on all functions in schema avuqo_lean_candidate from public,anon,authenticated,service_role;
commit;
