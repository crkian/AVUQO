-- Disposable local synthetic schema only.
do $$ begin
 if current_database()<>'avuqo_tyres_ci_synthetic' then raise exception 'Wrong database'; end if;
end $$;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create table public.sources(connector_key text,status text,sync_enabled boolean,credential_status text,metadata jsonb);
create table public.affiliate_programs(provider text,region text,external_account_id text,metadata jsonb);
create table public.system_controls(control_key text primary key,enabled boolean);
create table public.feed_import_records(id uuid primary key default gen_random_uuid(),merchant_id text,merchant_product_id text,title text,price numeric,currency text,status text,reviewed_at timestamptz,metadata jsonb,image_url text,brand text,category text);
insert into public.sources values ('awin','active',true,'ready','{"owner_attested_release_enabled":true}');
insert into public.affiliate_programs values ('awin','GB','12715','{"publication_approved":true,"owner_joined_accepted_attestation":{"membership_status":"accepted"}}');
insert into public.system_controls values ('source_ingestion',true),('global_emergency_stop',false);
