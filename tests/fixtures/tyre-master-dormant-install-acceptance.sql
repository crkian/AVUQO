\set ON_ERROR_STOP on
-- Separate disposable database, no production evidence or credentials.
do $guard$
begin
 if current_database()<>'avuqo_tyre_master_install_ci_synthetic' then raise exception 'Wrong fixture database'; end if;
end;
$guard$;
-- Synthetic supplier boundaries: exercise actual admission SQL, not actual supplier authentication.
create schema avuqo_compact_shadow;
create table avuqo_compact_shadow.compact_first_snapshots(digest text,normalization_version text,sealed_at timestamptz,expected_rows integer,object_key text);
create table avuqo_compact_shadow.compact_first_memberships(digest text,normalization_version text,sku text,row_hash text);
create table public.awin_bulk_import_jobs(private_import_id uuid,snapshot_sha256 text,advertiser_id text,feed_id text,state text,completed_at timestamptz,validated_total integer,committed_rows integer);
create table public.awin_private_snapshot_validations(advertiser_id text,feed_id text,snapshot_sha256 text,object_key text,actual_rows integer,rights_verified boolean,ready_to_stage boolean,critical_issues integer,validated_at timestamptz);
create table avuqo_compact_shadow.fixture_payloads(hash text,sku text,payload jsonb,legacy jsonb);
create table avuqo_compact_shadow.fixture_rights(allowed boolean);
insert into avuqo_compact_shadow.fixture_rights values(true);
create function avuqo_compact_shadow.require_pneus_rights() returns void language plpgsql as $$ begin if not exists(select 1 from avuqo_compact_shadow.fixture_rights where allowed) then raise exception 'Synthetic rights revoked' using errcode='42501'; end if; end $$;
create function avuqo_compact_shadow.restore_versioned_row(h text,s text) returns jsonb language sql as $$ select payload from avuqo_compact_shadow.fixture_payloads where hash=h and sku=s $$;
create function avuqo_compact_shadow.legacy_row(i uuid,s text) returns jsonb language sql as $$ select legacy from avuqo_compact_shadow.fixture_payloads where sku=s $$;

-- Synthetic reconciliation boundaries, never production supplier credentials.
create table public.awin_tyre_live_observations(advertiser_id text,feed_id text,snapshot_sha256 text,row_count integer,observed_at timestamptz,provenance text);
create table public.sources(connector_key text,status text,sync_enabled boolean,credential_status text,metadata jsonb);
create table public.affiliate_programs(provider text,region text,external_account_id text,metadata jsonb);
create table public.system_controls(control_key text,enabled boolean);
create table public.feed_import_records(id uuid primary key,import_id uuid,merchant_id text,merchant_product_id text,title text,price numeric,currency text,status text,reviewed_at timestamptz,metadata jsonb,image_url text);
create table public.awin_tyre_private_price_changes(record_id text,sku text,previous_price numeric,new_price numeric,snapshot_sha256 text,observed_at timestamptz);

-- Sentinel: the dormant installation must not modify live reconciliation.
create function public.recheck_tyres_uk_exact_private_batch(text,jsonb)
returns table(sku text) language sql as $$ select 'unchanged-sentinel'::text $$;
create temp table original_recheck as
 select pg_get_functiondef('public.recheck_tyres_uk_exact_private_batch(text,jsonb)'::regprocedure) as definition;
\ir ../../docs/tyres/sql/master-private-dormant-install-candidate.sql
do $verify$
declare role_name text; rel record; proc record; total integer:=0;
begin
 if (select definition from original_recheck) is distinct from pg_get_functiondef('public.recheck_tyres_uk_exact_private_batch(text,jsonb)'::regprocedure) then raise exception 'Existing reconciliation was modified'; end if;
 if (select sku from public.recheck_tyres_uk_exact_private_batch('test','[]')) is distinct from 'unchanged-sentinel' then raise exception 'Existing reconciliation changed behaviour'; end if;
 for rel in select c.oid,c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='avuqo_tyre_master_private' and c.relkind='r' loop
  total:=total+1;
  if not rel.relrowsecurity then raise exception 'RLS absent: %',rel.relname; end if;
  if exists(select 1 from unnest(array['anon','authenticated','service_role']) as a(r) where has_table_privilege(r,rel.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) then raise exception 'Application table grant: %',rel.relname; end if;
  if exists(select 1 from aclexplode(coalesce((select relacl from pg_class where oid=rel.oid),acldefault('r',(select relowner from pg_class where oid=rel.oid)))) where grantee=0) then raise exception 'PUBLIC table grant'; end if;
  execute format('select count(*) from avuqo_tyre_master_private.%I',rel.relname) into strict role_name;
  if role_name::integer<>0 then raise exception 'Unexpected installed data: %',rel.relname; end if;
 end loop;
 if total<>7 then raise exception 'Unexpected private table count: %',total; end if;
 for proc in select p.oid,p.proname,p.prosecdef,p.proacl,p.proowner from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='avuqo_tyre_master_private' loop
  if proc.prosecdef or exists(select 1 from unnest(array['anon','authenticated','service_role']) as a(r) where has_function_privilege(r,proc.oid,'EXECUTE')) or exists(select 1 from aclexplode(coalesce(proc.proacl,acldefault('f',proc.proowner))) where grantee=0) then raise exception 'Unexpected function access: %',proc.proname; end if;
 end loop;
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_schema_privilege(role_name,'avuqo_tyre_master_private','USAGE,CREATE') then raise exception 'Unexpected private schema access: %',role_name; end if;
 end loop;
 if avuqo_tyre_master_private.link_approved_review(gen_random_uuid()) is not null then raise exception 'Unknown review admitted'; end if;
end;
$verify$;
-- Future functions may inherit global PUBLIC EXECUTE; schema USAGE must remain denied.
-- Every new private function must explicitly revoke EXECUTE. Do not alter global defaults.
begin;
create table avuqo_tyre_master_private.fixture_future_table(id integer);
create function avuqo_tyre_master_private.fixture_future_function() returns integer language sql as $$ select 1 $$;
do $defaults$
begin
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where (has_schema_privilege(r,'avuqo_tyre_master_private','USAGE') and has_function_privilege(r,'avuqo_tyre_master_private.fixture_future_function()','EXECUTE')) or has_table_privilege(r,'avuqo_tyre_master_private.fixture_future_table','SELECT,INSERT,UPDATE,DELETE')) then raise exception 'Unexpected default privileges'; end if;
end;
$defaults$;
rollback;
