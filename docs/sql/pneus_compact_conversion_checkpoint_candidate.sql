-- Review-only database checkpoint foundation. Install after private reader.
-- Intentionally no service-role execution grant for mutation: a future
-- catalogue transaction must call this routine only after its own writes.
begin;
create table avuqo_compact_shadow.conversion_checkpoints (
 digest text not null,
 normalization_version text not null check(normalization_version='gbp_v2'),
 cursor_sku text not null default '' check(length(cursor_sku)<=250 and cursor_sku=btrim(cursor_sku)),
 processed integer not null default 0 check(processed between 0 and 25000),
 revision integer not null default 0 check(revision between 0 and 25000),
 complete boolean not null default false,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(digest,normalization_version),
 foreign key(digest,normalization_version) references avuqo_compact_shadow.compact_first_snapshots(digest,normalization_version),
 check((processed=0)=(cursor_sku=''))
);
alter table avuqo_compact_shadow.conversion_checkpoints enable row level security;
revoke all on avuqo_compact_shadow.conversion_checkpoints from public,anon,authenticated,service_role;

create function avuqo_compact_shadow.lock_conversion_checkpoint(p_digest text,p_version text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare c avuqo_compact_shadow.conversion_checkpoints%rowtype; s avuqo_compact_shadow.compact_first_snapshots%rowtype;
begin
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version=p_version and sealed_at is not null;
 if not found or p_version is distinct from 'gbp_v2' or not exists(select 1 from storage.objects o join storage.buckets b on b.id=o.bucket_id where b.id='awin-bulk-private-snapshots' and b.public=false and o.name=s.object_key)
 then raise exception 'conversion archive unavailable' using errcode='23514'; end if;
 insert into avuqo_compact_shadow.conversion_checkpoints(digest,normalization_version) values(p_digest,p_version) on conflict do nothing;
 select * into strict c from avuqo_compact_shadow.conversion_checkpoints where digest=p_digest and normalization_version=p_version for update;
 return jsonb_build_object('digest',c.digest,'version',c.normalization_version,'after',c.cursor_sku,'processed',c.processed,'revision',c.revision,'complete',c.complete);
end $$;

-- This primitive cannot prove catalogue writes occurred. Keep DBA-only
-- until an audited, fixed-purpose transaction couples conversion and cursor.
create function avuqo_compact_shadow.advance_conversion_checkpoint(p_digest text,p_version text,p_revision integer,p_after text,p_processed integer,p_skus text[])
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare c jsonb; s avuqo_compact_shadow.compact_first_snapshots%rowtype; actual text[]; n integer; last_sku text; total integer;
begin
 c:=avuqo_compact_shadow.lock_conversion_checkpoint(p_digest,p_version);
 if p_revision is null or p_after is null or p_processed is null then raise exception 'invalid prior checkpoint' using errcode='23514'; end if;
 if (c->>'revision')::integer<>p_revision or c->>'after'<>p_after or (c->>'processed')::integer<>p_processed then return jsonb_build_object('status','conflict'); end if;
 if (c->>'complete')::boolean then raise exception 'conversion already complete' using errcode='23514'; end if;
 n:=cardinality(p_skus);
 if n is null or n not between 1 and 250 then raise exception 'invalid conversion page size' using errcode='23514'; end if;
 select * into strict s from avuqo_compact_shadow.compact_first_snapshots where digest=p_digest and normalization_version=p_version;
 select array_agg(q.sku order by q.sku) into actual from
 (select m.sku from avuqo_compact_shadow.compact_first_memberships m where m.digest=p_digest and m.normalization_version=p_version and m.sku>p_after order by m.sku limit n) q;
 if actual is distinct from p_skus or p_processed+n>s.expected_rows then raise exception 'conversion page mismatch' using errcode='23514'; end if;
 last_sku:=actual[n]; total:=p_processed+n;
 if (total=s.expected_rows) is distinct from (not exists(select 1 from avuqo_compact_shadow.compact_first_memberships m where m.digest=p_digest and m.normalization_version=p_version and m.sku>last_sku)) then raise exception 'conversion terminal mismatch' using errcode='23514'; end if;
 update avuqo_compact_shadow.conversion_checkpoints set cursor_sku=last_sku,processed=total,revision=p_revision+1,complete=(total=s.expected_rows),updated_at=clock_timestamp() where digest=p_digest and normalization_version=p_version;
 return jsonb_build_object('status','committed','revision',p_revision+1,'processed',total,'after',last_sku);
end $$;
revoke all on function avuqo_compact_shadow.lock_conversion_checkpoint(text,text) from public,anon,authenticated,service_role;
revoke all on function avuqo_compact_shadow.advance_conversion_checkpoint(text,text,integer,text,integer,text[]) from public,anon,authenticated,service_role;
commit;
