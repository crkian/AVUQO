\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'avuqo_universal_ci_synthetic' then raise exception 'synthetic database required'; end if;
end $$;
\ir ../../docs/sql/lean_nested_storage_candidate.sql
begin;
do $$
declare s bigint; other bigint; b bigint; r jsonb; r2 jsonb; v jsonb; n bigint; rejected boolean;
begin
 insert into avuqo_lean_candidate.scopes(source_id,merchant,feed) values('synthetic','496','bench') returning id into s;
 insert into avuqo_lean_candidate.scopes(source_id,merchant,feed) values('synthetic','736','bench') returning id into other;
 b:=avuqo_lean_candidate.begin_snapshot(s,decode(repeat('a',64),'hex'),decode(repeat('b',64),'hex'),2,'2026-01-01T00:00:00Z');
 if b<>avuqo_lean_candidate.begin_snapshot(s,decode(repeat('a',64),'hex'),decode(repeat('b',64),'hex'),2,'2026-01-01T00:00:00Z') then raise exception 'manifest retry mismatch'; end if;
 r:='{"id":"row-1","source_id":"synthetic","run_id":"run-1","source_record_id":"sku","raw_data":{"feed_id":"bench","permitted_image_gallery":["synthetic"],"catalogue_classification":null},"normalized_data":{"merchantExternalId":"496","description":"synthetic","raw":{"unknown":true}},"extra":42}';
 r2:=jsonb_set(r,'{id}','"row-2"')#-'{normalized_data,raw}';
 if avuqo_lean_candidate.append_chunk(s,b,0,jsonb_build_array(r)) then raise exception 'first append reused'; end if;
 if not avuqo_lean_candidate.append_chunk(s,b,0,jsonb_build_array(r)) then raise exception 'exact replay not reused'; end if;
 rejected:=false;
 begin perform avuqo_lean_candidate.append_chunk(s,b,0,jsonb_build_array(r2)); exception when others then if sqlerrm<>'lean receipt conflict' then raise; end if; rejected:=true; end;
 if not rejected then raise exception 'changed retry accepted'; end if;
 rejected:=false;
 begin perform avuqo_lean_candidate.seal_snapshot(s,b); exception when others then if sqlerrm<>'lean incomplete snapshot' then raise; end if; rejected:=true; end;
 if not rejected then raise exception 'partial snapshot sealed'; end if;
 rejected:=false;
 begin perform avuqo_lean_candidate.restore_page(s,b,null,1); exception when others then if sqlerrm<>'lean sealed snapshot required' then raise; end if; rejected:=true; end;
 if not rejected then raise exception 'partial recovery accepted'; end if;
 rejected:=false;
 begin perform avuqo_lean_candidate.append_chunk(s,b,1,jsonb_build_array(jsonb_set(r2,'{normalized_data,merchantExternalId}','"736"'))); exception when others then if sqlerrm<>'lean row scope mismatch' then raise; end if; rejected:=true; end;
 if not rejected then raise exception 'cross merchant accepted'; end if;
 rejected:=false;
 begin perform avuqo_lean_candidate.append_chunk(s,b,1,jsonb_build_array(jsonb_set(r,'{normalized_data,description}','"rollback-only"'))); exception when unique_violation then rejected:=true; end;
 if not rejected then raise exception 'duplicate membership accepted'; end if;
 select count(*) into n from avuqo_lean_candidate.payloads where scope_id=s;
 if n<>4 then raise exception 'failed append leaked payloads'; end if;
 perform avuqo_lean_candidate.append_chunk(s,b,1,jsonb_build_array(r2));
 -- Seal must verify every row, not just counts.
 rejected:=false;
 begin
  update avuqo_lean_candidate.payloads set payload='"corrupted"' where scope_id=s and kind=3;
  perform avuqo_lean_candidate.seal_snapshot(s,b);
 exception when others then if sqlerrm<>'lean payload integrity failure' then raise; end if; rejected:=true; end;
 if not rejected then raise exception 'corrupt snapshot sealed'; end if;
 if avuqo_lean_candidate.seal_snapshot(s,b)<>2 then raise exception 'seal count mismatch'; end if;
 select x into v from avuqo_lean_candidate.restore_page(s,b,null,1) x;
 if v is distinct from r then raise exception 'first row mismatch'; end if;
 select x into v from avuqo_lean_candidate.restore_page(s,b,'row-1',1) x;
 if v is distinct from r2 then raise exception 'missing field reconstruction mismatch'; end if;
 rejected:=false;
 begin perform avuqo_lean_candidate.restore_page(other,b,null,1); exception when others then if sqlerrm<>'lean sealed snapshot required' then raise; end if; rejected:=true; end;
 if not rejected then raise exception 'cross scope recovery'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) role_name where has_schema_privilege(role_name,'avuqo_lean_candidate','USAGE') or has_function_privilege(role_name,'avuqo_lean_candidate.restore_page(bigint,bigint,text,integer)','EXECUTE')) then raise exception 'unexpected grant'; end if;
end $$;
rollback;
