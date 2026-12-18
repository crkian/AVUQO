-- Candidate only. Restricted technical reviewer transport; no public grants.
-- Technical facts must be established outside SQL by a trusted reviewer.
begin;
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
commit;
