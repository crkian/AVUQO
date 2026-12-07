\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'avuqo_universal_ci_synthetic' then raise exception 'synthetic database required'; end if;
end $$;
\ir ../../docs/sql/lean_archive_registry_candidate.sql
begin;
do $$
declare s bigint; a bigint; b bigint; a2 bigint; b2 bigint; r jsonb; p jsonb; changed jsonb; d bytea; denied boolean; recovered jsonb;
begin
 insert into avuqo_lean_candidate.scopes(source_id,merchant,feed) values('archive-test','496','bench') returning id into s;
 r:='{"id":"archive-row-1","source_id":"archive-test","run_id":"run-1","source_record_id":"sku","raw_data":{"feed_id":"bench","catalogue_classification":null},"normalized_data":{"merchantExternalId":"496","description":"synthetic"}}';
 p:=jsonb_build_array(r);
 changed:=jsonb_build_array(jsonb_set(r,'{normalized_data,description}','"changed"'));
 -- Synthetic trusted manifest only; no real source provenance implied.
 d:=decode(repeat('1',64),'hex');
 insert into avuqo_lean_candidate.archives(scope_id,raw_digest,normalized_digest,raw_object_key,normalized_object_key,version,expected_rows,verified_at,observed_at)
 values(s,decode(repeat('2',64),'hex'),d,'synthetic-raw','lean-ingestion-v1/archive-test/496/bench/'||encode(d,'hex')||'.ndjson','lean-ingestion-v1',1,now(),'2026-01-01T00:00:00Z') returning id into a;
 denied:=false;
 begin perform avuqo_lean_candidate.begin_archived_snapshot(a); exception when others then if sqlerrm<>'archive chunks incomplete' then raise; end if; denied:=true; end;
 if not denied then raise exception 'incomplete archive accepted'; end if;
 insert into avuqo_lean_candidate.archive_chunks values(a,0,1,avuqo_lean_candidate.archive_chunk_hash(s,0,p));
 b:=avuqo_lean_candidate.begin_archived_snapshot(a);
 if b<>avuqo_lean_candidate.begin_archived_snapshot(a) then raise exception 'archive begin not idempotent'; end if;
 denied:=false;
 begin insert into avuqo_lean_candidate.archive_chunks values(a,1,1,avuqo_lean_candidate.archive_chunk_hash(s,1,p)); exception when others then if sqlerrm<>'archive already bound' then raise; end if; denied:=true; end;
 if not denied then raise exception 'bound archive expanded'; end if;
 denied:=false;
 begin update avuqo_lean_candidate.archive_chunks set rows=2 where archive_id=a; exception when others then if sqlerrm<>'immutable archive evidence' then raise; end if; denied:=true; end;
 if not denied then raise exception 'archive chunk changed'; end if;
 denied:=false;
 begin perform avuqo_lean_candidate.append_archived_chunk(a,0,changed); exception when others then if sqlerrm<>'archive chunk mismatch' then raise; end if; denied:=true; end;
 if not denied then raise exception 'wrong archive chunk accepted'; end if;
 if avuqo_lean_candidate.append_archived_chunk(a,0,p) then raise exception 'unexpected reuse'; end if;
 if not avuqo_lean_candidate.append_archived_chunk(a,0,p) then raise exception 'archive replay not reused'; end if;
 if avuqo_lean_candidate.seal_archived_snapshot(a)<>1 then raise exception 'archive seal failed'; end if;
 select x into recovered from avuqo_lean_candidate.restore_page(s,b,null,1) x;
 if recovered is distinct from r then raise exception 'archive recovery mismatch'; end if;
 -- Even a privileged generic append of altered content cannot pass archived seal.
 d:=decode(repeat('3',64),'hex');
 insert into avuqo_lean_candidate.archives(scope_id,raw_digest,normalized_digest,raw_object_key,normalized_object_key,version,expected_rows,verified_at,observed_at)
 values(s,decode(repeat('4',64),'hex'),d,'synthetic-raw-2','lean-ingestion-v1/archive-test/496/bench/'||encode(d,'hex')||'.ndjson','lean-ingestion-v1',1,now(),'2026-01-01T00:00:00Z') returning id into a2;
 insert into avuqo_lean_candidate.archive_chunks values(a2,0,1,avuqo_lean_candidate.archive_chunk_hash(s,0,p));
 b2:=avuqo_lean_candidate.begin_archived_snapshot(a2);
 denied:=false;
 begin perform avuqo_lean_candidate.append_chunk(s,b2,0,changed); exception when others then if sqlerrm<>'archive journal mismatch' then raise; end if; denied:=true; end;
 if not denied then raise exception 'altered generic chunk committed'; end if;
 if exists(select 1 from avuqo_lean_candidate.members where snapshot_id=b2) then raise exception 'failed generic append leaked members'; end if;
 denied:=false;
 begin perform avuqo_lean_candidate.seal_archived_snapshot(a2); exception when others then if sqlerrm<>'archive chunk coverage mismatch' then raise; end if; denied:=true; end;
 if not denied then raise exception 'incomplete generic snapshot sealed through archive'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) role_name where has_function_privilege(role_name,'avuqo_lean_candidate.begin_archived_snapshot(bigint)','EXECUTE') or has_table_privilege(role_name,'avuqo_lean_candidate.archives','SELECT')) then raise exception 'archive grant leak'; end if;
end $$;
rollback;
