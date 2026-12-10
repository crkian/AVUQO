\set ON_ERROR_STOP on
-- Disposable local database only. No production source data or credentials.
do $$ begin
 if current_database() <> 'avuqo_universal_ci_synthetic' then raise exception 'synthetic database required'; end if;
end $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
\ir ../../docs/sql/universal_compact_writer_candidate.sql
\ir ../../docs/sql/nested_ingestion_storage_candidate.sql
begin;
do $$
declare
 a text:='awin:496:synthetic'; b text:='awin:45747:synthetic'; v text:='v1';
 d text:=repeat('a',64); d2 text:=repeat('b',64); t timestamptz:='2026-01-01T00:00:00Z';
 p jsonb:='[{"identity":{"sku":"one"},"content":{"title":"synthetic"},"observation":{"price":25},"receipt":{"run":"one"}}]';
 p2 jsonb:='[{"identity":{"sku":"two"},"content":{"title":"synthetic"},"observation":{"price":24},"receipt":{"run":"one"}}]';
 r jsonb; n bigint; denied boolean;
begin
 if not avuqo_universal_compact_candidate.begin_snapshot(a,v,d,repeat('e',64),2,t) then raise exception 'begin failed'; end if;
 if avuqo_universal_compact_candidate.begin_snapshot(a,v,d,repeat('e',64),2,t) then raise exception 'begin not idempotent'; end if;
 denied:=false;
 begin perform avuqo_universal_compact_candidate.begin_snapshot(a,v,d,repeat('e',64),3,t); exception when others then if sqlerrm<>'manifest conflict' then raise; end if; denied:=true; end;
 if not denied then raise exception 'manifest conflict accepted'; end if;
 denied:=false;
 begin perform avuqo_universal_compact_candidate.begin_snapshot(a,v,d,repeat('f',64),2,t); exception when others then if sqlerrm<>'manifest conflict' then raise; end if; denied:=true; end;
 if not denied then raise exception 'changed normalized digest accepted'; end if;
 if avuqo_universal_compact_candidate.checkpoint(a,v,d)->>'normalized_digest' is distinct from repeat('e',64) then raise exception 'checkpoint digest mismatch'; end if;
 r:=avuqo_universal_compact_candidate.append_chunk(a,v,d,0,p);
 if r is distinct from '{"sequence":0,"rows":1,"reused":false}'::jsonb then raise exception 'bad receipt'; end if;
 r:=avuqo_universal_compact_candidate.append_chunk(a,v,d,0,p);
 if r is distinct from '{"sequence":0,"rows":1,"reused":true}'::jsonb then raise exception 'bad retry'; end if;
 denied:=false;
 begin perform avuqo_universal_compact_candidate.append_chunk(a,v,d,0,p2); exception when others then if sqlerrm<>'receipt conflict' then raise; end if; denied:=true; end;
 if not denied then raise exception 'conflicting retry accepted'; end if;
 denied:=false;
 begin perform avuqo_universal_compact_candidate.seal_snapshot(a,v,d); exception when others then if sqlerrm<>'incomplete snapshot' then raise; end if; denied:=true; end;
 if not denied then raise exception 'partial seal accepted'; end if;
 denied:=false;
 begin perform avuqo_universal_compact_candidate.restore_page(a,v,d,null,1); exception when others then if sqlerrm<>'sealed snapshot required' then raise; end if; denied:=true; end;
 if not denied then raise exception 'unsealed recovery accepted'; end if;
 denied:=false;
 begin perform avuqo_universal_compact_candidate.append_chunk(a,v,d,2,p2); exception when others then if sqlerrm<>'checkpoint mismatch' then raise; end if; denied:=true; end;
 if not denied then raise exception 'gap accepted'; end if;
 -- Duplicate identity in a new batch must roll back the entire transaction.
 denied:=false;
 begin perform avuqo_universal_compact_candidate.append_chunk(a,v,d,1,jsonb_set(p,'{0,observation,price}','99')); exception when unique_violation then denied:=true; end;
 if not denied then raise exception 'duplicate identity accepted'; end if;
 select count(*) into n from avuqo_universal_compact_candidate.payloads where scope=a;
 if n<>2 then raise exception 'failed batch leaked payload'; end if;
 perform avuqo_universal_compact_candidate.append_chunk(a,v,d,1,p2);
 if avuqo_universal_compact_candidate.seal_snapshot(a,v,d)<>2 then raise exception 'seal count'; end if;
 if avuqo_universal_compact_candidate.seal_snapshot(a,v,d)<>2 then raise exception 'seal retry'; end if;
 select count(*) into n from avuqo_universal_compact_candidate.payloads where scope=a;
 if n<>3 then raise exception 'dedup count'; end if;
 select jsonb_build_object('identity',m.identity,'content',c.payload,'observation',o.payload,'receipt',m.receipt) into r
 from avuqo_universal_compact_candidate.members m
 join avuqo_universal_compact_candidate.payloads c on (c.scope,c.version,c.kind,c.hash)=(m.scope,m.version,m.content_kind,m.content_hash)
 join avuqo_universal_compact_candidate.payloads o on (o.scope,o.version,o.kind,o.hash)=(m.scope,m.version,m.observation_kind,m.observation_hash)
 where m.scope=a and m.digest=d and m.identity='{"sku":"one"}';
 if r is distinct from p->0 then raise exception 'reconstruction mismatch'; end if;
 select z into r from avuqo_universal_compact_candidate.restore_page(a,v,d,null,1) z;
 if r is distinct from p->0 then raise exception 'first recovery page mismatch'; end if;
 select z into r from avuqo_universal_compact_candidate.restore_page(a,v,d,r->'identity',1) z;
 if r is distinct from p2->0 then raise exception 'second recovery page mismatch'; end if;
 select count(*) into n from avuqo_universal_compact_candidate.restore_page(a,v,d,r->'identity',1);
 if n<>0 then raise exception 'recovery page did not end'; end if;
 denied:=false;
 begin perform avuqo_universal_compact_candidate.restore_page(a,v,d,null,251); exception when others then if sqlerrm<>'invalid recovery cursor' then raise; end if; denied:=true; end;
 if not denied then raise exception 'unbounded recovery accepted'; end if;
 -- Deliberate DBA corruption inside a rolled-back exception subtransaction.
 denied:=false;
 begin
  update avuqo_universal_compact_candidate.payloads set payload='{"title":"corrupt"}' where scope=a and kind='content';
  perform avuqo_universal_compact_candidate.restore_page(a,v,d,null,2);
 exception when others then if sqlerrm<>'recovery payload integrity failure' then raise; end if; denied:=true; end;
 if not denied then raise exception 'corrupt payload recovered'; end if;
 perform avuqo_universal_compact_candidate.begin_snapshot(b,v,d,repeat('e',64),1,t);
 perform avuqo_universal_compact_candidate.append_chunk(b,v,d,0,p);
 perform avuqo_universal_compact_candidate.seal_snapshot(b,v,d);
 perform avuqo_universal_compact_candidate.begin_snapshot(a,v,d2,repeat('e',64),1,t);
 perform avuqo_universal_compact_candidate.append_chunk(a,v,d2,0,p);
 perform avuqo_universal_compact_candidate.seal_snapshot(a,v,d2);
 select count(*) into n from avuqo_universal_compact_candidate.payloads where scope=a;
 if n<>3 then raise exception 'cross-snapshot reuse failed'; end if;
 if exists(select 1 from avuqo_universal_compact_candidate.payloads x join avuqo_universal_compact_candidate.payloads y on x.hash=y.hash where x.scope=a and y.scope=b) then raise exception 'scope hash leak'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) role_name where has_schema_privilege(role_name,'avuqo_universal_compact_candidate','USAGE') or has_function_privilege(role_name,'avuqo_universal_compact_candidate.append_chunk(text,text,text,integer,jsonb)','EXECUTE')) then raise exception 'unexpected grant'; end if;
end $$;
do $$
declare h text; h2 text; denied boolean;
begin
 h:=avuqo_universal_compact_candidate.intern_nested('awin:source:736:48599','normalized_data:description','"synthetic"'::jsonb);
 h2:=avuqo_universal_compact_candidate.intern_nested('awin:source:736:48599','normalized_data:description','"synthetic"'::jsonb);
 if h<>h2 then raise exception 'nested reuse failed'; end if;
 if avuqo_universal_compact_candidate.resolve_nested('awin:source:736:48599','normalized_data:description',h) is distinct from '"synthetic"'::jsonb then raise exception 'nested recovery failed'; end if;
 denied:=false;
 begin perform avuqo_universal_compact_candidate.resolve_nested('awin:source:496:89987','normalized_data:description',h); exception when no_data_found then denied:=true; end;
 if not denied then raise exception 'nested scope leak'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'avuqo_universal_compact_candidate.resolve_nested(text,text,text)','EXECUTE')) then raise exception 'nested grant leak'; end if;
end $$;
rollback;
do $$ begin
 if exists(select 1 from avuqo_universal_compact_candidate.snapshots) or exists(select 1 from avuqo_universal_compact_candidate.payloads) then raise exception 'fixture rollback failed'; end if;
end $$;
