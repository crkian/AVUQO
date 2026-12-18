-- Private review ledger candidate; apply only after master storage candidate.
-- Receipt admission must be backed by the actual authenticated import ledger.
-- No client role can create receipts or reviews; no public offers are created.
begin;
create table avuqo_tyre_master_private.source_receipts (
 import_id text not null check (btrim(import_id) <> ''),
 advertiser_id text not null, feed_id text not null,
 sku text not null check (length(sku) between 1 and 256 and btrim(sku) <> ''),
 digest text not null check (digest ~ '^[a-f0-9]{64}$'),
 source_record_ref text not null check (btrim(source_record_ref) <> ''),
 authenticated_at timestamptz not null, completed_at timestamptz not null,
 primary key(import_id,advertiser_id,feed_id,sku,digest),
 check ((advertiser_id='12715' and feed_id='93988') or (advertiser_id='15236' and feed_id='26513'))
);
create table avuqo_tyre_master_private.technical_reviews (
 review_id uuid primary key default gen_random_uuid(),
 import_id text not null, advertiser_id text not null, feed_id text not null, sku text not null, digest text not null,
 identity_key text not null check (length(identity_key) between 1 and 1500),
 gtin text check (gtin ~ '^[0-9]{14}$' and gtin <> '00000000000000'),
 evidence jsonb not null check (jsonb_typeof(evidence)='object'),
 reviewer_ref text not null check (btrim(reviewer_ref) <> ''),
 reviewed_at timestamptz not null default now(),
 approved boolean not null default false,
 unique(import_id,advertiser_id,feed_id,sku,digest),
 foreign key(import_id,advertiser_id,feed_id,sku,digest) references avuqo_tyre_master_private.source_receipts(import_id,advertiser_id,feed_id,sku,digest)
);
alter table avuqo_tyre_master_private.source_receipts enable row level security;
alter table avuqo_tyre_master_private.technical_reviews enable row level security;
revoke all on avuqo_tyre_master_private.source_receipts, avuqo_tyre_master_private.technical_reviews from public,anon,authenticated,service_role;
-- This is a restricted candidate entrypoint, not a replacement for import authentication.
create function avuqo_tyre_master_private.link_approved_review(p_review uuid)
returns uuid language plpgsql security invoker set search_path=pg_catalog as $review$
declare r avuqo_tyre_master_private.technical_reviews%rowtype;
begin
 select * into r from avuqo_tyre_master_private.technical_reviews where review_id=p_review and approved for share;
 if not found then return null; end if;
 return avuqo_tyre_master_private.link_reviewed_candidate(r.identity_key,r.gtin,r.advertiser_id,r.feed_id,r.sku,r.digest);
end;
$review$;
revoke all on function avuqo_tyre_master_private.link_approved_review(uuid) from public,anon,authenticated,service_role;
commit;
