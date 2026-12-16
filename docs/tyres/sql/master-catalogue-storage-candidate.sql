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
-- Owner-only prototype: the caller must first validate reviewed technical
-- evidence and authenticate the source observation against the import ledger.
-- Global transaction lock deliberately serializes this initial private writer.
create function avuqo_tyre_master_private.link_reviewed_candidate(
 p_identity text,p_gtin text,p_advertiser text,p_feed text,p_sku text,p_digest text
) returns uuid language plpgsql security invoker set search_path = pg_catalog as $writer$
declare
 v_id uuid;
 v_count integer;
 v_conflict boolean;
 v_sum integer := 0;
 i integer;
begin
 if p_identity is null or length(p_identity) not between 1 and 1500
 or p_advertiser is null or p_feed is null
 or not ((p_advertiser='12715' and p_feed='93988') or (p_advertiser='15236' and p_feed='26513'))
 or p_sku is null or length(p_sku) not between 1 and 256 or btrim(p_sku)=''
 or p_digest is null or p_digest !~ '^[a-f0-9]{64} then
  return null;
 end if;
 if p_gtin is not null then
  if p_gtin !~ '^[0-9]{14}$' or p_gtin='00000000000000' then return null; end if;
  for i in 1..13 loop
   v_sum := v_sum + substring(p_gtin from i for 1)::integer * case when i%2=1 then 3 else 1 end;
  end loop;
  if (10-v_sum%10)%10 <> substring(p_gtin from 14 for 1)::integer then return null; end if;
 end if;
 lock table avuqo_tyre_master_private.masters, avuqo_tyre_master_private.supplier_products, avuqo_tyre_master_private.observations in share row exclusive mode;
 select count(*), bool_or(m.identity_key<>p_identity or (m.gtin is not null and p_gtin is not null and m.gtin<>p_gtin))
 into v_count,v_conflict
 from avuqo_tyre_master_private.masters m
 where m.identity_key=p_identity or m.gtin=p_gtin or exists (
 select 1 from avuqo_tyre_master_private.supplier_products s
 where s.master_id=m.id and s.advertiser_id=p_advertiser and s.feed_id=p_feed and s.sku=p_sku);
 if v_count>1 or coalesce(v_conflict,false) then return null; end if;
 if v_count=0 then
  insert into avuqo_tyre_master_private.masters(identity_key,gtin)
  values(p_identity,p_gtin) returning id into v_id;
 else
  select id into strict v_id from avuqo_tyre_master_private.masters where identity_key=p_identity;
  update avuqo_tyre_master_private.masters set gtin=p_gtin where id=v_id and gtin is null and p_gtin is not null;
 end if;
 insert into avuqo_tyre_master_private.supplier_products(advertiser_id,feed_id,sku,master_id)
 values(p_advertiser,p_feed,p_sku,v_id) on conflict (advertiser_id,feed_id,sku) do nothing;
 insert into avuqo_tyre_master_private.observations(advertiser_id,feed_id,sku,master_id,digest)
 values(p_advertiser,p_feed,p_sku,v_id,p_digest) on conflict (advertiser_id,feed_id,sku,digest) do nothing;
 return v_id;
end;
$writer$;
revoke all on function avuqo_tyre_master_private.link_reviewed_candidate(text,text,text,text,text,text) from public,anon,authenticated,service_role;
commit;
 or p_gtin='00000000000000' then return null; end if;
  for i in 1..13 loop
   v_sum := v_sum + substring(p_gtin from i for 1)::integer * case when i%2=1 then 3 else 1 end;
  end loop;
  if (10-v_sum%10)%10 <> substring(p_gtin from 14 for 1)::integer then return null; end if;
 end if;
 lock table avuqo_tyre_master_private.masters, avuqo_tyre_master_private.supplier_products, avuqo_tyre_master_private.observations in share row exclusive mode;
 select count(*), bool_or(m.identity_key<>p_identity or (m.gtin is not null and p_gtin is not null and m.gtin<>p_gtin))
 into v_count,v_conflict
 from avuqo_tyre_master_private.masters m
 where m.identity_key=p_identity or m.gtin=p_gtin or exists (
 select 1 from avuqo_tyre_master_private.supplier_products s
 where s.master_id=m.id and s.advertiser_id=p_advertiser and s.feed_id=p_feed and s.sku=p_sku);
 if v_count>1 or coalesce(v_conflict,false) then return null; end if;
 if v_count=0 then
  insert into avuqo_tyre_master_private.masters(identity_key,gtin)
  values(p_identity,p_gtin) returning id into v_id;
 else
  select id into strict v_id from avuqo_tyre_master_private.masters where identity_key=p_identity;
  update avuqo_tyre_master_private.masters set gtin=p_gtin where id=v_id and gtin is null and p_gtin is not null;
 end if;
 insert into avuqo_tyre_master_private.supplier_products(advertiser_id,feed_id,sku,master_id)
 values(p_advertiser,p_feed,p_sku,v_id) on conflict (advertiser_id,feed_id,sku) do nothing;
 insert into avuqo_tyre_master_private.observations(advertiser_id,feed_id,sku,master_id,digest)
 values(p_advertiser,p_feed,p_sku,v_id,p_digest) on conflict (advertiser_id,feed_id,sku,digest) do nothing;
 return v_id;
end;
$writer$;
revoke all on function avuqo_tyre_master_private.link_reviewed_candidate(text,text,text,text,text,text) from public,anon,authenticated,service_role;
commit;
