-- Review-only atomic release candidate. DO NOT run on production without separate authorization.
-- Frozen source commit: c5fa48c5efe9296bed5a719a4c371e3056f083d0
-- Requires existing private foundation and versioned legacy journal prerequisites.
-- No historical deletion, no capture activation, no publication.
begin;
set local lock_timeout='3s';
set local statement_timeout='120s';
do $release_gate$
begin
 if to_regnamespace('avuqo_compact_shadow') is null
 or to_regprocedure('avuqo_compact_shadow.require_pneus_rights()') is null
 or to_regprocedure('avuqo_compact_shadow.deny_mutation()') is null
 or to_regprocedure('avuqo_compact_shadow.legacy_row(uuid,text)') is null
 or not exists(select 1 from pg_attribute where attrelid=to_regclass('public.awin_bulk_import_jobs') and attname='normalization_version' and not attisdropped)
 then raise exception 'compact release prerequisites missing'; end if;
 if exists(select 1 from public.awin_bulk_import_jobs where advertiser_id='15236' and feed_id='26513' and state in ('snapshot_ready','running','retryable'))
 then raise exception 'legacy import drain incomplete'; end if;
 if not exists(select 1 from storage.buckets where id='awin-bulk-private-snapshots' and public=false)
 then raise exception 'private archive bucket unavailable'; end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='avuqo_compact_shadow' and c.relname in ('versioned_snapshots','versioned_row_payloads','versioned_memberships','compact_first_snapshots','compact_first_memberships','compact_first_chunks'))
 then raise exception 'compact release target already exists; reconcile exact schema before applying'; end if;
end $release_gate$;

-- Source: supabase/migrations/20261202174000_pneus_versioned_compact_archive.sql
-- Git blob: a0bc6b6f70e68fbff827d73d80f1a665b463cffc
-- Dormant DBA-only version-keyed archive evidence. Existing v1 remains unchanged.

create table avuqo_compact_shadow.versioned_snapshots (
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 normalization_version text not null check(normalization_version in ('legacy','gbp_v2')),
 journal_job_id uuid not null unique,
 import_id uuid not null unique,
 object_key text not null check(object_key='pneus-online/15236/26513/'||digest||'.csv.gz'),
 expected_rows integer not null check(expected_rows between 1 and 25000),
 expected_excluded integer not null check(expected_excluded between 0 and expected_rows),
 observed_at timestamptz not null,
 sealed_at timestamptz,
 primary key(digest,normalization_version)
);
create table avuqo_compact_shadow.versioned_row_payloads (
 hash text primary key check(hash ~ '^[a-f0-9]{64}$'),
 payload jsonb not null check(jsonb_typeof(payload)='object' and not (payload ? 'merchant_product_id'))
);
alter table avuqo_compact_shadow.versioned_row_payloads enable row level security;
revoke all on avuqo_compact_shadow.versioned_row_payloads from public,anon,authenticated,service_role;
create trigger versioned_payload_immutable before update or delete on avuqo_compact_shadow.versioned_row_payloads for each row execute function avuqo_compact_shadow.deny_mutation();
create function avuqo_compact_shadow.pool_versioned_row(p_row jsonb) returns text
language plpgsql security invoker set search_path=pg_catalog as $$
declare v jsonb; h text; stored jsonb;
begin
 if jsonb_typeof(p_row) is distinct from 'object' or jsonb_typeof(p_row->'merchant_product_id') is distinct from 'string' then raise exception 'invalid versioned payload' using errcode='23514'; end if;
 v:=p_row-'merchant_product_id';
 h:=encode(sha256(convert_to('pneus-versioned-row-v1'||chr(10)||v::text,'UTF8')),'hex');
 insert into avuqo_compact_shadow.versioned_row_payloads values(h,v) on conflict(hash) do nothing;
 select payload into stored from avuqo_compact_shadow.versioned_row_payloads where hash=h;
 if stored is distinct from v then raise exception 'versioned payload collision' using errcode='23514'; end if;
 return h;
end $$;
create function avuqo_compact_shadow.restore_versioned_row(p_hash text,p_sku text) returns jsonb
language plpgsql stable security invoker set search_path=pg_catalog as $$
declare v jsonb;
begin
 select payload into v from avuqo_compact_shadow.versioned_row_payloads where hash=p_hash;
 if not found or encode(sha256(convert_to('pneus-versioned-row-v1'||chr(10)||v::text,'UTF8')),'hex') is distinct from p_hash then raise exception 'versioned payload mismatch' using errcode='23514'; end if;
 return v||jsonb_build_object('merchant_product_id',p_sku);
end $$;
create table avuqo_compact_shadow.versioned_memberships (
 digest text not null, normalization_version text not null,
 sku text not null check(length(sku) between 1 and 250 and sku=btrim(sku)),
 row_hash text not null references avuqo_compact_shadow.versioned_row_payloads(hash),
 primary key(digest,normalization_version,sku),
 foreign key(digest,normalization_version) references avuqo_compact_shadow.versioned_snapshots(digest,normalization_version)
);
alter table avuqo_compact_shadow.versioned_snapshots enable row level security;
alter table avuqo_compact_shadow.versioned_memberships enable row level security;
revoke all on avuqo_compact_shadow.versioned_snapshots,avuqo_compact_shadow.versioned_memberships from public,anon,authenticated,service_role;
create function avuqo_compact_shadow.begin_versioned_snapshot(p_job uuid,p_digest text,p_version text) returns void
language plpgsql security invoker set search_path=pg_catalog as $$
declare j public.awin_bulk_import_jobs%rowtype; r public.feed_import_runs%rowtype; s public.large_feed_import_sessions%rowtype;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into j from public.awin_bulk_import_jobs where id=p_job and advertiser_id='15236' and feed_id='26513' and state='completed';
 if not found or p_version is null or p_version not in ('legacy','gbp_v2') or j.normalization_version is distinct from p_version or j.snapshot_sha256 is distinct from p_digest or j.validated_total not between 1 and 25000 or j.committed_rows is distinct from j.validated_total then raise exception 'invalid versioned journal' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('avuqo-pneus-versioned:'||p_digest||':'||p_version,0));
 select * into r from public.feed_import_runs where id=j.private_import_id;
 select * into s from public.large_feed_import_sessions where import_id=j.private_import_id;
 if r.id is null or r.merchant_id is distinct from '15236' or r.status is distinct from 'private_review' or r.permission_status is distinct from 'unverified' or r.total_count is distinct from j.validated_total or r.filename is distinct from 'GENAWIN__26513__PNEUS_'||(case when p_version='legacy' then 'AUTO_' else 'GBP_V2_' end)||left(p_digest,32)||'.csv.gz' or s.source_digest is distinct from p_digest or s.completed_at is null or s.committed_count is distinct from j.validated_total or not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots' and name=j.snapshot_object_key) then raise exception 'invalid versioned source binding' using errcode='23514'; end if;
 insert into avuqo_compact_shadow.versioned_snapshots values(p_digest,p_version,j.id,r.id,j.snapshot_object_key,j.validated_total,r.excluded_count,j.created_at,null);
end $$;
create function avuqo_compact_shadow.append_versioned_rows(p_digest text,p_version text,p_rows jsonb) returns integer
language plpgsql security invoker set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.versioned_snapshots%rowtype; x jsonb; sku text;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.versioned_snapshots where digest=p_digest and normalization_version=p_version for update;
 if not found or s.sealed_at is not null or jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text)>16777216 then raise exception 'invalid versioned batch' using errcode='23514'; end if;
 if jsonb_array_length(p_rows) not between 1 and 250 then raise exception 'invalid versioned batch size' using errcode='23514'; end if;
 if (select count(*) from avuqo_compact_shadow.versioned_memberships m where m.digest=p_digest and m.normalization_version=p_version)+jsonb_array_length(p_rows)>s.expected_rows then raise exception 'versioned batch exceeds count' using errcode='23514'; end if;
 for x in select value from jsonb_array_elements(p_rows) loop
 sku:=x->>'merchant_product_id';
 if sku is null or x->>'merchant_id' is distinct from '15236' or x->'metadata'->>'feed_id' is distinct from '26513' or x->'metadata'->>'release_approved' is distinct from 'false' or x->'metadata'->>'tyre_fitment_verified' is distinct from 'false' or x->'metadata'->>'source_image_rights_confirmed' is distinct from 'false' or x->'metadata'->>'source_description_rights_confirmed' is distinct from 'false' or x is distinct from avuqo_compact_shadow.legacy_row(s.import_id,sku) then raise exception 'versioned row parity or rights mismatch' using errcode='23514'; end if;
 insert into avuqo_compact_shadow.versioned_memberships values(p_digest,p_version,sku,avuqo_compact_shadow.pool_versioned_row(x));
 end loop;
 return jsonb_array_length(p_rows);
end $$;
create function avuqo_compact_shadow.seal_versioned_snapshot(p_digest text,p_version text) returns integer
language plpgsql security invoker set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.versioned_snapshots%rowtype; n bigint; e bigint;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.versioned_snapshots where digest=p_digest and normalization_version=p_version for update;
 if not found or s.sealed_at is not null then raise exception 'versioned snapshot not writable' using errcode='23514'; end if;
 select count(*),count(*) filter(where avuqo_compact_shadow.restore_versioned_row(row_hash,sku)->>'status'='excluded') into n,e from avuqo_compact_shadow.versioned_memberships where digest=p_digest and normalization_version=p_version;
 if n<>s.expected_rows or e<>s.expected_excluded or (select count(*) from public.feed_import_records where import_id=s.import_id)<>n or exists(select 1 from avuqo_compact_shadow.versioned_memberships m where m.digest=p_digest and m.normalization_version=p_version and avuqo_compact_shadow.restore_versioned_row(m.row_hash,m.sku) is distinct from avuqo_compact_shadow.legacy_row(s.import_id,m.sku)) then raise exception 'versioned seal parity mismatch' using errcode='23514'; end if;
 update avuqo_compact_shadow.versioned_snapshots set sealed_at=clock_timestamp() where digest=p_digest and normalization_version=p_version;
 return n::integer;
end $$;
create function avuqo_compact_shadow.require_versioned_seal() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if not exists(select 1 from avuqo_compact_shadow.versioned_snapshots where digest=new.digest and normalization_version=new.normalization_version and sealed_at is not null) then raise exception 'unsealed versioned archive' using errcode='23514'; end if;
 return null;
end $$;
create function avuqo_compact_shadow.guard_versioned_snapshot() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare n bigint; e bigint;
begin
 if tg_op='DELETE' then raise exception 'versioned snapshot deletion prohibited' using errcode='23514'; end if;
 if tg_op='INSERT' then
  if new.sealed_at is not null then raise exception 'cannot insert sealed versioned snapshot' using errcode='23514'; end if;
  return new;
 end if;
 if old.sealed_at is not null or new.sealed_at is null or (to_jsonb(old)-'sealed_at') is distinct from (to_jsonb(new)-'sealed_at') then raise exception 'versioned snapshot immutable' using errcode='23514'; end if;
 select count(*),count(*) filter(where avuqo_compact_shadow.restore_versioned_row(row_hash,sku)->>'status'='excluded') into n,e
 from avuqo_compact_shadow.versioned_memberships where digest=old.digest and normalization_version=old.normalization_version;
 if n<>old.expected_rows or e<>old.expected_excluded then raise exception 'versioned snapshot incomplete' using errcode='23514'; end if;
 return new;
end $$;
create function avuqo_compact_shadow.guard_versioned_member_insert() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.versioned_snapshots%rowtype;
begin
 select * into s from avuqo_compact_shadow.versioned_snapshots where digest=new.digest and normalization_version=new.normalization_version for update;
 if not found or s.sealed_at is not null then raise exception 'versioned membership not writable' using errcode='23514'; end if;
 if avuqo_compact_shadow.restore_versioned_row(new.row_hash,new.sku) is distinct from avuqo_compact_shadow.legacy_row(s.import_id,new.sku) then raise exception 'versioned membership parity mismatch' using errcode='23514'; end if;
 return new;
end $$;
create trigger versioned_snapshot_immutable before insert or update or delete on avuqo_compact_shadow.versioned_snapshots for each row execute function avuqo_compact_shadow.guard_versioned_snapshot();
create trigger versioned_member_insert before insert on avuqo_compact_shadow.versioned_memberships for each row execute function avuqo_compact_shadow.guard_versioned_member_insert();
create constraint trigger versioned_commit_guard after insert or update on avuqo_compact_shadow.versioned_snapshots deferrable initially deferred for each row execute function avuqo_compact_shadow.require_versioned_seal();
create trigger versioned_members_immutable before update or delete on avuqo_compact_shadow.versioned_memberships for each row execute function avuqo_compact_shadow.deny_mutation();
revoke all on all functions in schema avuqo_compact_shadow from public,anon,authenticated,service_role;
comment on table avuqo_compact_shadow.versioned_snapshots is 'Dormant version-keyed parity evidence; not retention authority. Caller independently verifies physical archive bytes.';

-- Source: docs/sql/pneus_compact_first_writer_candidate.sql
-- Git blob: e2b63800f9a2191bc714ca94616181aa2d6c298b
-- Review candidate only; requires versioned archive foundation.
-- DBA-only compact-first staging, independent of legacy import rows.
-- Caller must independently verify compressed source bytes, digest and exact normalized replay.

create table avuqo_compact_shadow.compact_first_snapshots (
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 normalization_version text not null check(normalization_version in ('legacy','gbp_v2')),
 object_key text not null check(object_key='pneus-online/15236/26513/'||digest||'.csv.gz'),
 expected_rows integer not null check(expected_rows between 1 and 25000),
 expected_excluded integer not null check(expected_excluded between 0 and expected_rows),
 observed_at timestamptz not null,
 sealed_at timestamptz,
 primary key(digest,normalization_version)
);
create table avuqo_compact_shadow.compact_first_memberships (
 digest text not null, normalization_version text not null,
 sku text not null check(length(sku) between 1 and 250 and sku=btrim(sku)),
 row_hash text not null references avuqo_compact_shadow.versioned_row_payloads(hash),
 primary key(digest,normalization_version,sku),
 foreign key(digest,normalization_version) references avuqo_compact_shadow.compact_first_snapshots(digest,normalization_version)
);
alter table avuqo_compact_shadow.compact_first_snapshots enable row level security;
alter table avuqo_compact_shadow.compact_first_memberships enable row level security;
revoke all on avuqo_compact_shadow.compact_first_snapshots,avuqo_compact_shadow.compact_first_memberships from public,anon,authenticated,service_role;

create function avuqo_compact_shadow.begin_compact_first(p_digest text,p_version text,p_rows integer,p_excluded integer,p_observed timestamptz)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype; k text;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_version is null or p_version not in ('legacy','gbp_v2') or p_rows is null or p_rows not between 1 and 25000 or p_excluded is null or p_excluded not between 0 and p_rows or p_observed is null or p_observed>now()+interval '5 minutes' then raise exception 'invalid compact-first manifest' using errcode='23514'; end if;
 k:='pneus-online/15236/26513/'||p_digest||'.csv.gz';
 if not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots' and name=k) then raise exception 'compact-first source object missing' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('avuqo-pneus-compact-first:'||p_digest||':'||p_version,0));
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version=p_version;
 if found then
  if s.sealed_at is null or s.expected_rows is distinct from p_rows or s.expected_excluded is distinct from p_excluded or s.observed_at is distinct from p_observed then raise exception 'compact-first manifest conflict' using errcode='23514'; end if;
  return false;
 end if;
 insert into avuqo_compact_shadow.compact_first_snapshots values(p_digest,p_version,k,p_rows,p_excluded,p_observed,null);
 return true;
end $$;

create function avuqo_compact_shadow.append_compact_first(p_digest text,p_version text,p_rows jsonb)
returns integer language plpgsql security invoker set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype; x jsonb; sku text;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version=p_version for update;
 if not found or s.sealed_at is not null or jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text)>16777216 then raise exception 'invalid compact-first batch' using errcode='23514'; end if;
 if jsonb_array_length(p_rows) not between 1 and 250 then raise exception 'invalid compact-first batch size' using errcode='23514'; end if;
 if (select count(*) from avuqo_compact_shadow.compact_first_memberships m where m.digest=p_digest and m.normalization_version=p_version)+jsonb_array_length(p_rows)>s.expected_rows then raise exception 'compact-first count exceeded' using errcode='23514'; end if;
 for x in select value from jsonb_array_elements(p_rows) loop
  sku:=x->>'merchant_product_id';
  if jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'merchant_product_id') is distinct from 'string' or sku is null or length(sku) not between 1 and 250 or sku<>btrim(sku)
   or x->>'merchant_id' is distinct from '15236' or x->'metadata'->>'feed_id' is distinct from '26513'
   or x->'metadata'->>'release_approved' is distinct from 'false' or x->'metadata'->>'tyre_fitment_verified' is distinct from 'false'
   or x->'metadata'->>'source_image_rights_confirmed' is distinct from 'false' or x->'metadata'->>'source_description_rights_confirmed' is distinct from 'false'
   or x->>'status' is null or x->>'status' not in ('review','excluded')
   or (x->>'status'='review' and (x->>'currency' is distinct from 'GBP' or (p_version='legacy' and x->'metadata'->>'source_currency_explicit' is distinct from 'true')))
   then raise exception 'compact-first private row gate' using errcode='23514'; end if;
  insert into avuqo_compact_shadow.compact_first_memberships values(p_digest,p_version,sku,avuqo_compact_shadow.pool_versioned_row(x));
 end loop;
 return jsonb_array_length(p_rows);
end $$;

create function avuqo_compact_shadow.seal_compact_first(p_digest text,p_version text)
returns integer language plpgsql security invoker set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype; n bigint; e bigint;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version=p_version for update;
 if not found or s.sealed_at is not null then raise exception 'compact-first manifest not writable' using errcode='23514'; end if;
 select count(*),count(*) filter(where avuqo_compact_shadow.restore_versioned_row(row_hash,sku)->>'status'='excluded') into n,e from avuqo_compact_shadow.compact_first_memberships where digest=p_digest and normalization_version=p_version;
 if n<>s.expected_rows or e<>s.expected_excluded then raise exception 'compact-first count mismatch' using errcode='23514'; end if;
 update avuqo_compact_shadow.compact_first_snapshots set sealed_at=clock_timestamp() where digest=p_digest and normalization_version=p_version;
 return n::integer;
end $$;

create function avuqo_compact_shadow.require_compact_first_seal() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if not exists(select 1 from avuqo_compact_shadow.compact_first_snapshots where digest=new.digest and normalization_version=new.normalization_version and sealed_at is not null) then raise exception 'unsealed compact-first transaction' using errcode='23514'; end if;
 return null;
end $$;
create constraint trigger compact_first_commit_guard after insert or update on avuqo_compact_shadow.compact_first_snapshots deferrable initially deferred for each row execute function avuqo_compact_shadow.require_compact_first_seal();
create trigger compact_first_members_immutable before update or delete on avuqo_compact_shadow.compact_first_memberships for each row execute function avuqo_compact_shadow.deny_mutation();
create function avuqo_compact_shadow.guard_compact_first_snapshot() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
declare n bigint; e bigint;
begin
 if tg_op='DELETE' then raise exception 'compact-first immutable' using errcode='23514'; end if;
 if tg_op='INSERT' then
  if new.sealed_at is not null then raise exception 'compact-first premature seal' using errcode='23514'; end if;
 elsif old.sealed_at is not null or new.sealed_at is null or (to_jsonb(old)-'sealed_at') is distinct from (to_jsonb(new)-'sealed_at') then raise exception 'compact-first immutable' using errcode='23514';
 end if;
 if tg_op='UPDATE' then
  select count(*),count(*) filter(where avuqo_compact_shadow.restore_versioned_row(row_hash,sku)->>'status'='excluded') into n,e from avuqo_compact_shadow.compact_first_memberships where digest=old.digest and normalization_version=old.normalization_version;
  if n<>old.expected_rows or e<>old.expected_excluded then raise exception 'compact-first incomplete seal' using errcode='23514'; end if;
 end if;
 return new;
end $$;
create trigger compact_first_snapshot_guard before insert or update or delete on avuqo_compact_shadow.compact_first_snapshots for each row execute function avuqo_compact_shadow.guard_compact_first_snapshot();
create function avuqo_compact_shadow.guard_compact_first_member() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype;
begin
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=new.digest and normalization_version=new.normalization_version for update;
 if not found or s.sealed_at is not null then raise exception 'compact-first membership closed' using errcode='23514'; end if;
 return new;
end $$;
create trigger compact_first_member_guard before insert on avuqo_compact_shadow.compact_first_memberships for each row execute function avuqo_compact_shadow.guard_compact_first_member();
revoke all on all functions in schema avuqo_compact_shadow from public,anon,authenticated,service_role;

-- Source: docs/sql/pneus_compact_first_resume_candidate.sql
-- Git blob: 127cca1094fc95e1cc1bebf2d43d4c4c95203fd0
-- Review candidate only. Apply after the atomic compact-first candidate.
-- Durable unsealed staging is private and never a publication or retention grant.

drop trigger compact_first_commit_guard on avuqo_compact_shadow.compact_first_snapshots;
create table avuqo_compact_shadow.compact_first_chunks (
 digest text not null, normalization_version text not null,
 sequence integer not null check(sequence between 0 and 24999),
 batch_hash text not null check(batch_hash ~ '^[a-f0-9]{64}$'),
 row_count integer not null check(row_count between 1 and 250),
 primary key(digest,normalization_version,sequence),
 foreign key(digest,normalization_version) references avuqo_compact_shadow.compact_first_snapshots(digest,normalization_version)
);
alter table avuqo_compact_shadow.compact_first_chunks enable row level security;
revoke all on avuqo_compact_shadow.compact_first_chunks from public,anon,authenticated,service_role;
create trigger compact_first_chunks_immutable before update or delete on avuqo_compact_shadow.compact_first_chunks for each row execute function avuqo_compact_shadow.deny_mutation();

create or replace function avuqo_compact_shadow.begin_compact_first(p_digest text,p_version text,p_rows integer,p_excluded integer,p_observed timestamptz)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype; k text;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_version is null or p_version not in ('legacy','gbp_v2') or p_rows is null or p_rows not between 1 and 25000 or p_excluded is null or p_excluded not between 0 and p_rows or p_observed is null or p_observed>now()+interval '5 minutes' then raise exception 'invalid compact-first manifest' using errcode='23514'; end if;
 k:='pneus-online/15236/26513/'||p_digest||'.csv.gz';
 if not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots' and name=k) then raise exception 'compact-first source object missing' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('avuqo-pneus-compact-first:'||p_digest||':'||p_version,0));
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version=p_version;
 if found then
  if s.expected_rows is distinct from p_rows or s.expected_excluded is distinct from p_excluded or s.observed_at is distinct from p_observed then raise exception 'compact-first manifest conflict' using errcode='23514'; end if;
  return false;
 end if;
 insert into avuqo_compact_shadow.compact_first_snapshots values(p_digest,p_version,k,p_rows,p_excluded,p_observed,null);
 return true;
end $$;

create function avuqo_compact_shadow.append_compact_first_chunk(p_digest text,p_version text,p_sequence integer,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype; c avuqo_compact_shadow.compact_first_chunks%rowtype; h text; n integer; next_sequence integer;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version=p_version for update;
 if not found or p_sequence is null or p_sequence not between 0 and 24999 or jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text)>16777216 then raise exception 'invalid compact-first checkpoint batch' using errcode='23514'; end if;
 n:=jsonb_array_length(p_rows);
 if n not between 1 and 250 then raise exception 'invalid compact-first checkpoint size' using errcode='23514'; end if;
 if not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots' and name=s.object_key) then raise exception 'compact-first source object missing' using errcode='23514'; end if;
 h:=encode(sha256(convert_to('pneus-compact-chunk-v1'||chr(10)||p_rows::text,'UTF8')),'hex');
 select * into c from avuqo_compact_shadow.compact_first_chunks where digest=p_digest and normalization_version=p_version and sequence=p_sequence;
 if found then
  if c.batch_hash is distinct from h or c.row_count is distinct from n then raise exception 'compact-first checkpoint conflict' using errcode='23514'; end if;
  return jsonb_build_object('sequence',p_sequence,'rows',n,'reused',true);
 end if;
 select coalesce(max(sequence)+1,0) into next_sequence from avuqo_compact_shadow.compact_first_chunks where digest=p_digest and normalization_version=p_version;
 if s.sealed_at is not null or p_sequence<>next_sequence then raise exception 'compact-first sequence mismatch' using errcode='23514'; end if;
 if avuqo_compact_shadow.append_compact_first(p_digest,p_version,p_rows)<>n then raise exception 'compact-first append count mismatch' using errcode='23514'; end if;
 insert into avuqo_compact_shadow.compact_first_chunks values(p_digest,p_version,p_sequence,h,n);
 return jsonb_build_object('sequence',p_sequence,'rows',n,'reused',false);
end $$;

create function avuqo_compact_shadow.compact_first_checkpoint(p_digest text,p_version text)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 select jsonb_build_object('digest',s.digest,'version',s.normalization_version,'expected_rows',s.expected_rows,'expected_excluded',s.expected_excluded,'observed_at',s.observed_at,'sealed',s.sealed_at is not null,'next_sequence',coalesce(max(c.sequence)+1,0),'committed_rows',coalesce(sum(c.row_count),0))
 from avuqo_compact_shadow.compact_first_snapshots s left join avuqo_compact_shadow.compact_first_chunks c using(digest,normalization_version)
 where s.digest=p_digest and s.normalization_version=p_version
 group by s.digest,s.normalization_version,s.expected_rows,s.expected_excluded,s.observed_at,s.sealed_at
$$;

-- Apply the receipt guard even if the original sealing function is called.
create function avuqo_compact_shadow.guard_compact_first_receipts() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
declare n bigint; c bigint; last_sequence integer;
begin
 if new.sealed_at is not null and old.sealed_at is null then
  perform avuqo_compact_shadow.require_pneus_rights();
  if not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots' and name=new.object_key) then raise exception 'compact-first source object missing' using errcode='23514'; end if;
  select coalesce(sum(row_count),0),count(*),max(sequence) into n,c,last_sequence from avuqo_compact_shadow.compact_first_chunks where digest=new.digest and normalization_version=new.normalization_version;
  if n<>new.expected_rows or c<1 or last_sequence<>c-1 then raise exception 'compact-first receipts incomplete' using errcode='23514'; end if;
 end if;
 return new;
end $$;
create trigger compact_first_receipt_guard before update on avuqo_compact_shadow.compact_first_snapshots for each row execute function avuqo_compact_shadow.guard_compact_first_receipts();

create function avuqo_compact_shadow.read_sealed_compact_first(p_digest text,p_version text,p_after text default '',p_limit integer default 250)
returns table(sku text,payload jsonb) language plpgsql stable security invoker set search_path=pg_catalog as $$
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 if p_limit is null or p_limit not between 1 and 250 or p_after is null then raise exception 'invalid compact-first page' using errcode='23514'; end if;
 return query select m.sku,avuqo_compact_shadow.restore_versioned_row(m.row_hash,m.sku)
 from avuqo_compact_shadow.compact_first_memberships m join avuqo_compact_shadow.compact_first_snapshots s using(digest,normalization_version)
 where m.digest=p_digest and m.normalization_version=p_version and s.sealed_at is not null and m.sku>p_after
 order by m.sku limit p_limit;
end $$;
revoke all on all functions in schema avuqo_compact_shadow from public,anon,authenticated,service_role;

-- Source: docs/sql/pneus_compact_service_transport_candidate.sql
-- Git blob: 92a61edcf42ef4ae020ab648729ea86eecf75373
-- Candidate only: narrowly scoped server transport for the compact writer.
-- Install after compact-first resume candidate. No direct archive table grants,
-- no public SECURITY DEFINER functions, no publication or retention authority.

create function avuqo_compact_shadow.service_compact_write(
 p_operation text,p_digest text,p_version text,p_rows jsonb,p_sequence integer,
 p_expected_rows integer,p_expected_excluded integer,p_observed timestamptz)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 if p_operation is null or p_operation not in ('begin','checkpoint','append','seal')
  or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
  or p_version is null or p_version not in ('legacy','gbp_v2') then
  raise exception 'invalid compact transport request' using errcode='23514';
 end if;
 if not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots'
  and name='pneus-online/15236/26513/'||p_digest||'.csv.gz') then
  raise exception 'compact transport archive missing' using errcode='23514';
 end if;
 if p_operation='begin' then
  if p_rows is not null or p_sequence is not null or p_expected_rows is null
   or p_expected_excluded is null or p_observed is null then
   raise exception 'invalid compact begin request' using errcode='23514';
  end if;
  return to_jsonb(avuqo_compact_shadow.begin_compact_first(p_digest,p_version,p_expected_rows,p_expected_excluded,p_observed));
 end if;
 if p_expected_rows is not null or p_expected_excluded is not null or p_observed is not null then
  raise exception 'unexpected compact manifest arguments' using errcode='23514';
 end if;
 if p_operation='append' then
  if p_rows is null or p_sequence is null then raise exception 'invalid compact append request' using errcode='23514'; end if;
  return avuqo_compact_shadow.append_compact_first_chunk(p_digest,p_version,p_sequence,p_rows);
 end if;
 if p_rows is not null or p_sequence is not null then
  raise exception 'unexpected compact batch arguments' using errcode='23514';
 end if;
 if p_operation='checkpoint' then
  return avuqo_compact_shadow.compact_first_checkpoint(p_digest,p_version);
 end if;
 -- Concurrent completion/retry is idempotent, including a lost seal reply.
 select * into s from avuqo_compact_shadow.compact_first_snapshots
 where digest=p_digest and normalization_version=p_version for update;
 if not found then raise exception 'compact manifest missing' using errcode='23514'; end if;
 if s.sealed_at is not null then return to_jsonb(s.expected_rows); end if;
 return to_jsonb(avuqo_compact_shadow.seal_compact_first(p_digest,p_version));
end $$;

revoke all on function avuqo_compact_shadow.service_compact_write(text,text,text,jsonb,integer,integer,integer,timestamptz) from public,anon,authenticated,service_role;
grant usage on schema avuqo_compact_shadow to service_role;
grant execute on function avuqo_compact_shadow.service_compact_write(text,text,text,jsonb,integer,integer,integer,timestamptz) to service_role;

create function public.pneus_compact_private_write(
 p_operation text,p_digest text,p_version text,p_rows jsonb default null,p_sequence integer default null,
 p_expected_rows integer default null,p_expected_excluded integer default null,p_observed timestamptz default null)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if current_user<>'service_role' then raise exception 'compact transport denied' using errcode='42501'; end if;
 return avuqo_compact_shadow.service_compact_write(p_operation,p_digest,p_version,p_rows,p_sequence,p_expected_rows,p_expected_excluded,p_observed);
end $$;
revoke all on function public.pneus_compact_private_write(text,text,text,jsonb,integer,integer,integer,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.pneus_compact_private_write(text,text,text,jsonb,integer,integer,integer,timestamptz) to service_role;

-- Source: docs/sql/pneus_compact_capture_discovery_candidate.sql
-- Git blob: 87069159ee8a37b5a7ba4534817ebb1ab7339e47
-- Review-only candidate, after pneus_compact_service_transport_candidate.sql.
-- Discover a single existing unsealed GBP capture before downloading again.
-- No rows are changed; no direct grants on compact tables.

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

-- Source: docs/sql/pneus_compact_capture_registration_candidate.sql
-- Git blob: 9653c006022aa433f98f21eb112646fed4371fbc
-- Review-only candidate. Apply after compact capture discovery candidate.
-- Registers only a verified GBP archive manifest; no legacy rows or publication.

create function avuqo_compact_shadow.register_pneus_capture(p_digest text,p_rows integer,p_excluded integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s avuqo_compact_shadow.compact_first_snapshots%rowtype; reused boolean;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_rows is null or p_rows not between 1 and 25000
 or p_excluded is null or p_excluded not between 0 and p_rows-1 then
 raise exception 'invalid compact capture manifest' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('avuqo-pneus-capture-registration',0));
 perform pg_advisory_xact_lock(hashtextextended('avuqo-pneus-compact-first:'||p_digest||':gbp_v2',0));
 perform avuqo_compact_shadow.require_pneus_rights();
 if not exists(select 1 from storage.objects where bucket_id='awin-bulk-private-snapshots' and name='pneus-online/15236/26513/'||p_digest||'.csv.gz')
 then raise exception 'compact capture archive missing' using errcode='23514'; end if;
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version='gbp_v2';
 reused:=found;
 if reused then
  if s.expected_rows is distinct from p_rows or s.expected_excluded is distinct from p_excluded then
   raise exception 'compact capture manifest conflict' using errcode='23514'; end if;
 else
  if exists(select 1 from avuqo_compact_shadow.compact_first_snapshots where normalization_version='gbp_v2' and sealed_at is null) then
   raise exception 'compact capture queue occupied' using errcode='23514'; end if;
  perform avuqo_compact_shadow.begin_compact_first(p_digest,'gbp_v2',p_rows,p_excluded,clock_timestamp());
  select * into strict s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version='gbp_v2';
 end if;
 return jsonb_build_object('snapshot_sha256',s.digest,'snapshot_object_key',s.object_key,
 'validated_total',s.expected_rows,'normalization_version',s.normalization_version,
 'created_at',s.observed_at,'sealed',s.sealed_at is not null,'reused',reused);
end $$;
revoke all on function avuqo_compact_shadow.register_pneus_capture(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function avuqo_compact_shadow.register_pneus_capture(text,integer,integer) to service_role;
create function public.register_pneus_compact_capture(p_digest text,p_rows integer,p_excluded integer)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if current_user<>'service_role' then raise exception 'compact capture denied' using errcode='42501'; end if;
 return avuqo_compact_shadow.register_pneus_capture(p_digest,p_rows,p_excluded);
end $$;
revoke all on function public.register_pneus_compact_capture(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.register_pneus_compact_capture(text,integer,integer) to service_role;
commit;
