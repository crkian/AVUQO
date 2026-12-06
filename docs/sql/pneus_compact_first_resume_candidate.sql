-- Review candidate only. Apply after the atomic compact-first candidate.
-- Durable unsealed staging is private and never a publication or retention grant.
begin;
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
commit;
