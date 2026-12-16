-- Candidate private storage contract. No public grants or offer admission.
-- Install only after native acceptance and source-binding review.
begin;
create schema avuqo_tyre_master_private;
revoke all on schema avuqo_tyre_master_private from public, anon, authenticated;
create table avuqo_tyre_master_private.masters (
 id uuid primary key default gen_random_uuid(),
 identity_key text not null unique check (length(identity_key) between 1 and 1500),
 gtin text unique check (gtin ~ '^[0-9]{14}$' and gtin <> '00000000000000'),
 created_at timestamptz not null default now()
);
create table avuqo_tyre_master_private.supplier_products (
 advertiser_id text not null,
 feed_id text not null,
 sku text not null check (length(sku) between 1 and 256 and btrim(sku) <> ''),
 master_id uuid not null references avuqo_tyre_master_private.masters(id),
 primary key (advertiser_id,feed_id,sku),
 unique (advertiser_id,feed_id,sku,master_id),
 check ((advertiser_id='12715' and feed_id='93988') or (advertiser_id='15236' and feed_id='26513'))
);
create index tyre_master_supplier_lookup on avuqo_tyre_master_private.supplier_products(master_id);
create table avuqo_tyre_master_private.observations (
 advertiser_id text not null,
 feed_id text not null,
 sku text not null,
 master_id uuid not null,
 digest text not null check (digest ~ '^[a-f0-9]{64}$'),
 observed_at timestamptz not null default now(),
 primary key (advertiser_id,feed_id,sku,digest),
 foreign key (advertiser_id,feed_id,sku,master_id)
 references avuqo_tyre_master_private.supplier_products(advertiser_id,feed_id,sku,master_id)
);
alter table avuqo_tyre_master_private.masters enable row level security;
alter table avuqo_tyre_master_private.supplier_products enable row level security;
alter table avuqo_tyre_master_private.observations enable row level security;
revoke all on all tables in schema avuqo_tyre_master_private from public, anon, authenticated, service_role;
commit;
