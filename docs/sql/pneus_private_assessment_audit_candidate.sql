-- Review candidate: extend existing run journal, no new scheduled job.
begin;
alter table public.awin_private_cron_attempts
 add column pneus_private_assessment jsonb,
 add constraint awin_cron_pneus_assessment_shape check (
 pneus_private_assessment is null or (
 job_key='catalogue_conversion'
 and jsonb_typeof(pneus_private_assessment)='object'
 and coalesce(pneus_private_assessment->>'status','') in ('disabled','deferred','private_assessment_failed','no_private_assessment_work','advanced','complete','conflict')
 and octet_length(pneus_private_assessment::text)<=1024
 and (pneus_private_assessment - array['status','processed','held','private_candidates','no_direct_publication'])='{}'::jsonb
 and case when pneus_private_assessment->>'status' in ('advanced','complete','conflict','no_private_assessment_work') then
  coalesce(jsonb_typeof(pneus_private_assessment->'processed')='number'
  and jsonb_typeof(pneus_private_assessment->'held')='number'
  and jsonb_typeof(pneus_private_assessment->'private_candidates')='number'
  and (pneus_private_assessment->>'processed') ~ '^(0|[1-9][0-9]{0,2})$'
  and (pneus_private_assessment->>'held') ~ '^(0|[1-9][0-9]{0,2})$'
  and (pneus_private_assessment->>'private_candidates') ~ '^(0|[1-9][0-9]{0,2})$'
  and pneus_private_assessment->'no_direct_publication'='true'::jsonb
  and case when (pneus_private_assessment->>'processed') ~ '^(0|[1-9][0-9]{0,2})
 else pneus_private_assessment=jsonb_build_object('status',pneus_private_assessment->>'status') end
 ));
-- Existing table access controls unchanged. No raw product evidence stored.
commit;

   and (pneus_private_assessment->>'held') ~ '^(0|[1-9][0-9]{0,2})
 else pneus_private_assessment=jsonb_build_object('status',pneus_private_assessment->>'status') end
 ));
-- Existing table access controls unchanged. No raw product evidence stored.
commit;

   and (pneus_private_assessment->>'private_candidates') ~ '^(0|[1-9][0-9]{0,2})
 else pneus_private_assessment=jsonb_build_object('status',pneus_private_assessment->>'status') end
 ));
-- Existing table access controls unchanged. No raw product evidence stored.
commit;
 then
   (pneus_private_assessment->>'processed')::integer <=250
   and (pneus_private_assessment->>'processed')::integer=(pneus_private_assessment->>'held')::integer+(pneus_private_assessment->>'private_candidates')::integer
   and (pneus_private_assessment->>'status' not in ('conflict','no_private_assessment_work') or (pneus_private_assessment->>'processed')::integer=0)
   and (pneus_private_assessment->>'status'<>'advanced' or (pneus_private_assessment->>'processed')::integer>0)
   else false end,false)
 else pneus_private_assessment=jsonb_build_object('status',pneus_private_assessment->>'status') end
 ));
-- Existing table access controls unchanged. No raw product evidence stored.
commit;
