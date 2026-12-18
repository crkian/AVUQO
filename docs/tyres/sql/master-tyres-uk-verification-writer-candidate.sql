-- Candidate: owner-controlled attestation writer, not a source authenticator.
-- Call only from an independently authorised archive replay process. This
-- function checks binding and permissions, not physical archive bytes.
begin;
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
commit;
