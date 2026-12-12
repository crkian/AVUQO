-- Review candidate only; requires versioned archive foundation.
-- DBA-only compact-first staging, independent of legacy import rows.
-- Caller must independently verify compressed source bytes, digest and exact normalized replay.
begin;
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
commit;
