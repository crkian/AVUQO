-- Candidate only. Worker capture is not independent raw archive authentication.
-- An independent, owner-controlled verification ledger must be populated by a
-- future archive replay adapter; no application role may write attestations.
begin;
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
commit;
