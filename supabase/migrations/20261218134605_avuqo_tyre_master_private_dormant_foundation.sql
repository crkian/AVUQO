-- Consolidated DORMANT private installation candidate. Not a production migration.
-- No public recheck replacement, role grants, source data, archive uploads or publication.
-- Activate ingestion and approved review transport separately after release gates.
begin;
do $preflight$
begin
 if to_regnamespace('avuqo_tyre_master_private') is not null then raise exception 'Master schema already exists; reconcile rather than overwrite'; end if;
 if to_regprocedure('avuqo_compact_shadow.require_pneus_rights()') is null
 or to_regprocedure('avuqo_compact_shadow.restore_versioned_row(text,text)') is null
 or to_regprocedure('avuqo_compact_shadow.legacy_row(uuid,text)') is null
 or to_regclass('public.awin_bulk_import_jobs') is null
 or to_regclass('public.awin_private_snapshot_validations') is null
 or to_regclass('public.awin_tyre_live_observations') is null then raise exception 'Required source infrastructure absent'; end if;
end;
$preflight$;
-- SOURCE: master-catalogue-storage-candidate.sql (d938fc5054d770c2aa9244611c38e8620ecf49f9)
-- Candidate private storage contract. No public grants or offer admission.
-- Install only after native acceptance and source-binding review.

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
 or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' then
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

-- SOURCE: master-evidence-ledger-candidate.sql (a55e0a99d6bdb0585302025d3e6cb6486a22b6f2)
-- Private review ledger candidate; apply only after master storage candidate.
-- Receipt admission must be backed by the actual authenticated import ledger.
-- No client role can create receipts or reviews; no public offers are created.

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

-- SOURCE: master-pneus-receipt-admission-candidate.sql (5f88e0709fc1d6006f1aa7e869b149f05ae30510)
-- Candidate only: install after master evidence ledger and supplier source infrastructure.
-- Legacy reconstructed snapshots without validation cannot be admitted.
-- Receipt admission is private evidence storage, never technical approval or offer publication.

create function avuqo_tyre_master_private.admit_pneus_receipt(
 p_import uuid,p_snapshot text,p_sku text,p_expected_fingerprint text
) returns text language plpgsql security invoker set search_path=pg_catalog as $fn$
declare
 s record; j record; h text; payload jsonb; legacy jsonb; fingerprint text;
 validation_time timestamptz; ref text; existing record;
begin
 if p_import is null or p_snapshot is null or p_snapshot !~ '^[a-f0-9]{64}$'
 or p_sku is null or length(p_sku) not between 1 and 256 or btrim(p_sku)=''
 or p_expected_fingerprint is null or p_expected_fingerprint !~ '^[a-f0-9]{64}$' then return null; end if;
 perform avuqo_compact_shadow.require_pneus_rights();
 select * into s from avuqo_compact_shadow.compact_first_snapshots
 where digest=p_snapshot and normalization_version='legacy' and sealed_at is not null;
 if not found then return null; end if;
 select * into j from public.awin_bulk_import_jobs
 where private_import_id=p_import and snapshot_sha256=p_snapshot
 and advertiser_id='15236' and feed_id='26513' and state='completed'
 and completed_at is not null and validated_total=s.expected_rows
 and committed_rows=validated_total and validated_total>0;
 if not found then return null; end if;
 select max(v.validated_at) into validation_time
 from public.awin_private_snapshot_validations v
 where v.advertiser_id='15236' and v.feed_id='26513' and v.snapshot_sha256=p_snapshot
 and v.object_key=s.object_key and v.actual_rows=s.expected_rows
 and v.rights_verified is true and v.ready_to_stage is true and v.critical_issues=0
 and v.validated_at<=j.completed_at;
 if validation_time is null then return null; end if;
 select row_hash into h from avuqo_compact_shadow.compact_first_memberships
 where digest=p_snapshot and normalization_version='legacy' and sku=p_sku;
 if not found then return null; end if;
 payload:=avuqo_compact_shadow.restore_versioned_row(h,p_sku);
 legacy:=avuqo_compact_shadow.legacy_row(p_import,p_sku);
 if payload is null or legacy is null or payload->>'merchant_id' is distinct from '15236'
 or payload->>'merchant_product_id' is distinct from p_sku then return null; end if;
 if not coalesce(payload=legacy or ((payload-'price')=(legacy-'price')
 and jsonb_typeof(payload->'price')='string' and jsonb_typeof(legacy->'price')='number'
 and payload->>'price'=legacy->>'price'),false) then return null; end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array('avuqo-tyre-pneus-receipt-v1',
 '15236','26513',p_import::text,p_snapshot,'legacy',p_sku,h)::text,'UTF8')),'hex');
 if fingerprint is distinct from p_expected_fingerprint then return null; end if;
 ref:=jsonb_build_array('pneus-compact-legacy',p_snapshot,p_sku,h)::text;
 insert into avuqo_tyre_master_private.source_receipts
 (import_id,advertiser_id,feed_id,sku,digest,source_record_ref,authenticated_at,completed_at)
 values(p_import::text,'15236','26513',p_sku,fingerprint,ref,validation_time,j.completed_at)
 on conflict(import_id,advertiser_id,feed_id,sku,digest) do nothing;
 select * into existing from avuqo_tyre_master_private.source_receipts
 where import_id=p_import::text and advertiser_id='15236' and feed_id='26513'
 and sku=p_sku and digest=fingerprint;
 if not found or existing.source_record_ref is distinct from ref
 or existing.completed_at is distinct from j.completed_at then raise exception 'Pneus receipt conflict'; end if;
 return fingerprint;
end;
$fn$;
revoke all on function avuqo_tyre_master_private.admit_pneus_receipt(uuid,text,text,text) from public,anon,authenticated,service_role;

-- SOURCE: master-tyres-uk-recheck-evidence-candidate.sql (b4abc46041998ee4ef77b4b2598d989cd676cdd2)
-- Candidate only; reconcile current deployed recheck definition before installation.
-- Capture the exact recheck cohort, not stale metadata or an inferred raw-feed row.
-- This private evidence is not a technical approval or source receipt by itself.

create table avuqo_tyre_master_private.tyres_uk_recheck_evidence (
 snapshot_digest text not null check(snapshot_digest ~ '^[a-f0-9]{64}$'),
 record_id text not null, import_id text not null, sku text not null,
 observed_at timestamptz not null, payload jsonb not null,
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 primary key(snapshot_digest,record_id),
 unique(snapshot_digest,sku)
);
alter table avuqo_tyre_master_private.tyres_uk_recheck_evidence enable row level security;
revoke all on avuqo_tyre_master_private.tyres_uk_recheck_evidence from public,anon,authenticated,service_role;
create function avuqo_tyre_master_private.capture_tyres_uk_recheck(
 d text,r text,i text,s text,t timestamptz,p jsonb
) returns text language plpgsql security invoker set search_path=pg_catalog as $cap$
declare h text; existing record;
begin
 if d is null or r is null or i is null or s is null or t is null or p is null or jsonb_typeof(p) is distinct from 'object' or coalesce(p->>'source_row_sha256','') !~ '^[a-f0-9]{64}$' then raise exception 'Incomplete tyre capture'; end if;
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-tyres-uk-recheck-v1','12715','93988',d,r,i,s,p)::text,'UTF8')),'hex');
 insert into avuqo_tyre_master_private.tyres_uk_recheck_evidence values(d,r,i,s,t,p,h)
 on conflict(snapshot_digest,record_id) do nothing;
 select * into existing from avuqo_tyre_master_private.tyres_uk_recheck_evidence where snapshot_digest=d and record_id=r;
 if not found or existing.fingerprint is distinct from h or existing.payload is distinct from p
 or existing.import_id is distinct from i or existing.sku is distinct from s then raise exception 'Conflicting tyre recheck evidence'; end if;
 return s;
end;
$cap$;
revoke all on function avuqo_tyre_master_private.capture_tyres_uk_recheck(text,text,text,text,timestamptz,jsonb) from public,anon,authenticated,service_role;

-- SOURCE: master-tyres-uk-receipt-admission-candidate.sql (cf191b86b2d2f4f21a10777ee07ad7a1b2a59338)
-- Candidate only. Worker capture is not independent raw archive authentication.
-- An independent, owner-controlled verification ledger must be populated by a
-- future archive replay adapter; no application role may write attestations.

create table avuqo_tyre_master_private.tyres_uk_verified_rows (
 snapshot_digest text not null, record_id text not null,
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 raw_row_sha256 text not null check(raw_row_sha256 ~ '^[a-f0-9]{64}$'),
 verified_at timestamptz not null, verifier_ref text not null check(btrim(verifier_ref)<>''),
 primary key(snapshot_digest,record_id),
 foreign key(snapshot_digest,record_id) references avuqo_tyre_master_private.tyres_uk_recheck_evidence(snapshot_digest,record_id)
);
alter table avuqo_tyre_master_private.tyres_uk_verified_rows enable row level security;
revoke all on avuqo_tyre_master_private.tyres_uk_verified_rows from public,anon,authenticated,service_role;
create function avuqo_tyre_master_private.admit_tyres_uk_receipt(p_snapshot text,p_record text,p_fingerprint text)
returns text language plpgsql security invoker set search_path=pg_catalog as $fn$
declare e record; v record; h text; ref text; existing record;
begin
 if p_snapshot is null or p_snapshot !~ '^[a-f0-9]{64}$' or p_record is null or btrim(p_record)=''
 or p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$' then return null; end if;
 select * into e from avuqo_tyre_master_private.tyres_uk_recheck_evidence
 where snapshot_digest=p_snapshot and record_id=p_record;
 if not found then return null; end if;
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-tyres-uk-recheck-v1','12715','93988',e.snapshot_digest,e.record_id,e.import_id,e.sku,e.payload)::text,'UTF8')),'hex');
 if h is distinct from e.fingerprint or h is distinct from p_fingerprint then return null; end if;
 select * into v from avuqo_tyre_master_private.tyres_uk_verified_rows where snapshot_digest=p_snapshot and record_id=p_record;
 if not found or v.fingerprint is distinct from h or v.raw_row_sha256 is distinct from e.payload->>'source_row_sha256'
 or v.verified_at<e.observed_at or v.verified_at>now() then return null; end if;
 if not exists(select 1 from public.awin_tyre_live_observations o where o.advertiser_id='12715' and o.feed_id='93988'
 and o.snapshot_sha256=p_snapshot and o.provenance='current_authenticated_awin_full_download' and o.observed_at>=e.observed_at) then return null; end if;
 if not exists(select 1 from public.sources s join public.affiliate_programs a
 on a.provider='awin' and a.region='GB' and a.external_account_id='12715'
 where s.connector_key='awin' and s.status='active' and s.sync_enabled=true and s.credential_status='ready'
 and s.metadata->>'owner_attested_release_enabled'='true'
 and a.metadata->>'publication_approved'='true'
 and a.metadata->'owner_joined_accepted_attestation'->>'membership_status'='accepted') then return null; end if;
 if (select count(*) from public.system_controls c where
 (c.control_key='source_ingestion' and c.enabled=true) or (c.control_key='global_emergency_stop' and c.enabled=false))<>2 then return null; end if;
 ref:=jsonb_build_array('tyres-uk-recheck-v1',p_snapshot,p_record,v.raw_row_sha256)::text;
 insert into avuqo_tyre_master_private.source_receipts
 (import_id,advertiser_id,feed_id,sku,digest,source_record_ref,authenticated_at,completed_at)
 values(e.import_id,'12715','93988',e.sku,h,ref,e.observed_at,v.verified_at)
 on conflict(import_id,advertiser_id,feed_id,sku,digest) do nothing;
 select * into existing from avuqo_tyre_master_private.source_receipts where import_id=e.import_id
 and advertiser_id='12715' and feed_id='93988' and sku=e.sku and digest=h;
 if not found or existing.source_record_ref is distinct from ref or existing.authenticated_at is distinct from e.observed_at
 or existing.completed_at is distinct from v.verified_at then raise exception 'Tyres UK receipt conflict'; end if;
 return h;
end;
$fn$;
revoke all on function avuqo_tyre_master_private.admit_tyres_uk_receipt(text,text,text) from public,anon,authenticated,service_role;

-- SOURCE: master-tyres-uk-verification-writer-candidate.sql (a9faa3d503123d4c5e37cedb921c2d0bf31c9101)
-- Candidate: owner-controlled attestation writer, not a source authenticator.
-- Call only from an independently authorised archive replay process. This
-- function checks binding and permissions, not physical archive bytes.

create function avuqo_tyre_master_private.record_tyres_uk_archive_verification(
 p_snapshot text,p_record text,p_fingerprint text,p_raw_sha text,p_replayed_payload jsonb,p_verifier_ref text
) returns text language plpgsql security invoker set search_path=pg_catalog as $fn$
declare e record; v record; h text; stamp timestamptz:=now();
begin
 if p_snapshot is null or p_snapshot !~ '^[a-f0-9]{64}$'
 or p_record is null or btrim(p_record)=''
 or p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$'
 or p_raw_sha is null or p_raw_sha !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_replayed_payload) is distinct from 'object'
 or p_verifier_ref is null or length(btrim(p_verifier_ref)) not between 1 and 256 then return null; end if;
 select * into e from avuqo_tyre_master_private.tyres_uk_recheck_evidence
 where snapshot_digest=p_snapshot and record_id=p_record for share;
 if not found or e.observed_at>stamp or e.payload is distinct from p_replayed_payload
 or e.payload->>'source_row_sha256' is distinct from p_raw_sha then return null; end if;
 h:=encode(sha256(convert_to(jsonb_build_array('avuqo-tyres-uk-recheck-v1','12715','93988',e.snapshot_digest,e.record_id,e.import_id,e.sku,e.payload)::text,'UTF8')),'hex');
 if h is distinct from e.fingerprint or h is distinct from p_fingerprint then return null; end if;
 if not exists(select 1 from public.awin_tyre_live_observations o where o.advertiser_id='12715' and o.feed_id='93988'
 and o.snapshot_sha256=p_snapshot and o.provenance='current_authenticated_awin_full_download'
 and o.observed_at>=e.observed_at and o.observed_at<=stamp) then return null; end if;
 if not exists(select 1 from public.sources s join public.affiliate_programs a
 on a.provider='awin' and a.region='GB' and a.external_account_id='12715'
 where s.connector_key='awin' and s.status='active' and s.sync_enabled=true and s.credential_status='ready'
 and s.metadata->>'owner_attested_release_enabled'='true'
 and a.metadata->>'publication_approved'='true'
 and a.metadata->'owner_joined_accepted_attestation'->>'membership_status'='accepted') then return null; end if;
 if (select count(*) from public.system_controls c where
 (c.control_key='source_ingestion' and c.enabled=true) or (c.control_key='global_emergency_stop' and c.enabled=false))<>2 then return null; end if;
 insert into avuqo_tyre_master_private.tyres_uk_verified_rows
 (snapshot_digest,record_id,fingerprint,raw_row_sha256,verified_at,verifier_ref)
 values(p_snapshot,p_record,h,p_raw_sha,stamp,p_verifier_ref)
 on conflict(snapshot_digest,record_id) do nothing;
 select * into v from avuqo_tyre_master_private.tyres_uk_verified_rows where snapshot_digest=p_snapshot and record_id=p_record;
 if not found or v.fingerprint is distinct from h or v.raw_row_sha256 is distinct from p_raw_sha
 or v.verifier_ref is distinct from p_verifier_ref or v.verified_at<e.observed_at or v.verified_at>stamp
 then raise exception 'Tyres UK verification conflict'; end if;
 return h;
end;
$fn$;
revoke all on function avuqo_tyre_master_private.record_tyres_uk_archive_verification(text,text,text,text,jsonb,text) from public,anon,authenticated,service_role;

-- SOURCE: master-technical-review-writer-candidate.sql (7c7872fbbeb0d8a67cf56dd99eb01157305eaa87)
-- Candidate only. Restricted technical reviewer transport; no public grants.
-- Technical facts must be established outside SQL by a trusted reviewer.

alter table avuqo_tyre_master_private.technical_reviews
 add column approved_by text,
 add column approved_at timestamptz;
create function avuqo_tyre_master_private.stage_technical_review(
 p_import text,p_advertiser text,p_feed text,p_sku text,p_digest text,
 p_identity text,p_gtin text,p_evidence jsonb,p_refs jsonb,p_reviewer text
) returns uuid language plpgsql security invoker set search_path=pg_catalog as $fn$
declare k jsonb; field text; r record; rid uuid; n integer; total integer:=0; value_text text; normalized_oe jsonb; canonical_key text;
begin
 if p_identity is null or length(p_identity) not between 1 and 1500
 or p_reviewer is null or length(btrim(p_reviewer)) not between 1 and 1000
 or jsonb_typeof(p_evidence) is distinct from 'object'
 or jsonb_typeof(p_refs) is distinct from 'object'
 or p_evidence->'verified' is distinct from 'true'::jsonb then return null; end if;
 foreach field in array array['brand','model','width','profile','rim','load','speed','season','construction','xl','runFlat','oe','suffix'] || case when p_gtin is not null then array['gtin'] else array[]::text[] end loop
  if not (p_refs ? field) or jsonb_typeof(p_refs->field) is distinct from 'object'
   or jsonb_typeof(p_refs->field->'reference') is distinct from 'string'
   or length(btrim(p_refs->field->>'reference')) not between 1 and 1000
   or coalesce(p_refs->field->>'method','') not in ('manufacturer','supplier_explicit','independent_technical_review') then return null; end if;
 end loop;
 foreach field in array array['brand','model','load','speed','season','construction','suffix'] loop
  if jsonb_typeof(p_evidence->field) is distinct from 'string' then return null; end if;
 end loop;
 foreach field in array array['width','profile','rim'] loop
  if jsonb_typeof(p_evidence->field) is distinct from 'number' or coalesce(p_evidence->>field,'') !~ '^[0-9]{1,3}$' then return null; end if;
 end loop;
 if (p_evidence->>'width')::int not between 125 and 385 or (p_evidence->>'profile')::int not between 20 and 95
 or (p_evidence->>'rim')::int not between 10 and 26
 or jsonb_typeof(p_evidence->'xl') is distinct from 'boolean' or jsonb_typeof(p_evidence->'runFlat') is distinct from 'boolean'
 or jsonb_typeof(p_evidence->'oe') is distinct from 'array'
 or p_evidence->>'season' not in ('summer','winter','all-season') then return null; end if;
 if exists(select 1 from jsonb_array_elements(p_evidence->'oe') v where jsonb_typeof(v)<>'string' or btrim(v#>>'{}')='') then return null; end if;
 select coalesce(jsonb_agg(x order by x collate "C"),'[]'::jsonb) into normalized_oe
 from (select distinct upper(regexp_replace(btrim(normalize(v,NFC)),'[[:space:]]+',' ','g')) x from jsonb_array_elements_text(p_evidence->'oe') v) q;
 k:=jsonb_build_array('tyre-exact-v1',
 upper(regexp_replace(btrim(normalize(p_evidence->>'brand',NFC)),'[[:space:]]+',' ','g')),
 upper(regexp_replace(btrim(normalize(p_evidence->>'model',NFC)),'[[:space:]]+',' ','g')),
 (p_evidence->>'width')::int,(p_evidence->>'profile')::int,(p_evidence->>'rim')::int,
 upper(btrim(p_evidence->>'load')),upper(btrim(p_evidence->>'speed')),p_evidence->>'season',
 upper(regexp_replace(btrim(normalize(p_evidence->>'construction',NFC)),'[[:space:]]+',' ','g')),
 p_evidence->'xl',p_evidence->'runFlat',normalized_oe,
 upper(regexp_replace(btrim(normalize(p_evidence->>'suffix',NFC)),'[[:space:]]+',' ','g')));
 if k->>1='' or k->>2='' or k->>9='' or k->>6 !~ '^[0-9]{2,3}(/[0-9]{2,3})?$'
 or k->>7 not in ('A1','A2','A3','A4','A5','A6','A7','A8','B','C','D','E','F','G','J','K','L','M','N','P','Q','R','S','T','U','H','V','W','Y','(Y)') then return null; end if;
 foreach value_text in array string_to_array(k->>6,'/') loop
  if value_text::int not between 50 and 130 then return null; end if;
 end loop;
 -- Build compact JSON matching the existing TypeScript identity serialization.
 select '['||string_agg(case when jsonb_typeof(v)='array' then
  '['||coalesce((select string_agg(z::text,',' order by j) from jsonb_array_elements(v) with ordinality a(z,j)),'')||']'
  else v::text end,',' order by i)||']' into canonical_key
 from jsonb_array_elements(k) with ordinality a(v,i);
 if p_identity is distinct from canonical_key then return null; end if;
 if p_gtin is not null then
  if p_gtin !~ '^[0-9]{14}$' or p_gtin='00000000000000' then return null; end if;
  for n in 1..13 loop total:=total+substring(p_gtin from n for 1)::int*case when n%2=1 then 3 else 1 end; end loop;
  if (10-total%10)%10<>substring(p_gtin from 14 for 1)::int then return null; end if;
 end if;
 if not exists(select 1 from avuqo_tyre_master_private.source_receipts where import_id=p_import and advertiser_id=p_advertiser and feed_id=p_feed and sku=p_sku and digest=p_digest and authenticated_at<=completed_at and completed_at<=now()) then return null; end if;
 insert into avuqo_tyre_master_private.technical_reviews(import_id,advertiser_id,feed_id,sku,digest,identity_key,gtin,evidence,reviewer_ref)
 values(p_import,p_advertiser,p_feed,p_sku,p_digest,p_identity,p_gtin,jsonb_build_object('technical',p_evidence,'references',p_refs),p_reviewer)
 on conflict(import_id,advertiser_id,feed_id,sku,digest) do nothing;
 select * into r from avuqo_tyre_master_private.technical_reviews where import_id=p_import and advertiser_id=p_advertiser and feed_id=p_feed and sku=p_sku and digest=p_digest;
 if not found or r.identity_key is distinct from p_identity or r.gtin is distinct from p_gtin or r.reviewer_ref is distinct from p_reviewer or r.evidence is distinct from jsonb_build_object('technical',p_evidence,'references',p_refs) then raise exception 'Technical review conflict'; end if;
 return r.review_id;
end;
$fn$;
revoke all on function avuqo_tyre_master_private.stage_technical_review(text,text,text,text,text,text,text,jsonb,jsonb,text) from public,anon,authenticated,service_role;
-- Independent approver must explicitly approve this exact stored draft.
create function avuqo_tyre_master_private.approve_technical_review(p_review uuid,p_approver text)
returns uuid language plpgsql security invoker set search_path=pg_catalog as $approve$
declare r record; validated uuid;
begin
 if p_review is null or p_approver is null or length(btrim(p_approver)) not between 1 and 1000 then return null; end if;
 select * into r from avuqo_tyre_master_private.technical_reviews where review_id=p_review for update;
 if not found or btrim(p_approver)=btrim(r.reviewer_ref) then return null; end if;
 validated:=avuqo_tyre_master_private.stage_technical_review(r.import_id,r.advertiser_id,r.feed_id,r.sku,r.digest,r.identity_key,r.gtin,r.evidence->'technical',r.evidence->'references',r.reviewer_ref);
 if validated is distinct from p_review then return null; end if;
 if r.approved then
  if r.approved_by is distinct from p_approver or r.approved_at is null then return null; end if;
 else
  update avuqo_tyre_master_private.technical_reviews set approved=true,approved_by=p_approver,approved_at=now() where review_id=p_review;
 end if;
 return p_review;
end;
$approve$;
revoke all on function avuqo_tyre_master_private.approve_technical_review(uuid,text) from public,anon,authenticated,service_role;
-- Require durable explicit approval metadata before allowing master linkage.
create or replace function avuqo_tyre_master_private.link_approved_review(p_review uuid)
returns uuid language plpgsql security invoker set search_path=pg_catalog as $review$
declare r avuqo_tyre_master_private.technical_reviews%rowtype;
begin
 select * into r from avuqo_tyre_master_private.technical_reviews where review_id=p_review and approved for share;
 if not found or r.approved_by is null or r.approved_at is null or btrim(r.approved_by)=btrim(r.reviewer_ref)
 or r.approved_at<r.reviewed_at or r.approved_at>now() then return null; end if;
 return avuqo_tyre_master_private.link_reviewed_candidate(r.identity_key,r.gtin,r.advertiser_id,r.feed_id,r.sku,r.digest);
end;
$review$;
revoke all on function avuqo_tyre_master_private.link_approved_review(uuid) from public,anon,authenticated,service_role;
-- Defence in depth for all private relations and future default access.
revoke all on schema avuqo_tyre_master_private from public,anon,authenticated,service_role;
revoke all on all tables in schema avuqo_tyre_master_private from public,anon,authenticated,service_role;
revoke all on all functions in schema avuqo_tyre_master_private from public,anon,authenticated,service_role;
alter default privileges in schema avuqo_tyre_master_private revoke all on tables from public,anon,authenticated,service_role;
alter default privileges in schema avuqo_tyre_master_private revoke execute on functions from public,anon,authenticated,service_role;
commit;
