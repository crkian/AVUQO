-- Dormant DBA-only version-keyed archive evidence. Existing v1 remains unchanged.
begin;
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
commit;
