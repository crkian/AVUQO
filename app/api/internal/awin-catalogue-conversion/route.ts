import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "../../../../lib/supabase/admin";
import {stageLiveAwinCanonicalCandidates} from "../../../../lib/awin/private-live-canonical-stage";
import {checkedConversionCohort,type ConversionCohort} from "../../../../lib/awin/conversion-cohort";
import {runPneusCompactPrivateAssessment} from "../../../../lib/awin/pneus-compact-private-assessment-worker.mjs";
import {createPneusPrivateAssessmentTransport} from "../../../../lib/awin/pneus-compact-private-assessment-transport.mjs";

export const maxDuration=300;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
/** Bounded exact-evidence conversion. No direct activation or publication. */
export async function GET(request:NextRequest){
 const secret=process.env.CRON_SECRET;
 if(!secret||secret.length<16||request.headers.get("authorization")!==`Bearer ${secret}`)return reply({error:"Unauthorized"},401);
 if(new URL(request.url).search)return reply({error:"No batch overrides"},400);
 if(process.env.AWIN_PUBLISHER_ID!=="3135746"||!process.env.AWIN_DATAFEED_API_KEY)return reply({status:"credential_gate"},503);
 const db=createAdminClient();
 const start=Date.now();
 const batch=process.env.AWIN_CATALOGUE_SCALE_ENABLED==="true"?50:20;
 const maxCohorts=process.env.AWIN_CATALOGUE_SCALE_ENABLED==="true"?3:1;
 const deadline=start+90_000;
 const {data:attempt,error:claimError}=await db.rpc("claim_awin_catalogue_conversion");
 if(claimError)return reply({status:"conversion_claim_unavailable"},503);
 if(!attempt)return reply({status:"already_running"});
 let cohort:ConversionCohort|undefined;
 let accepted=0,selected=0,eligible=0,rejected=0,failedCohorts=0;
 const processedFeeds=new Set<string>();
 let status="conversion_failed",http=503;
 let privateAssessment:unknown={status:"disabled"};
 try{
  const slot=Math.floor(start/60000)%8;
  const seen=new Set<string>();
  for(let n=0;n<maxCohorts&&Date.now()<deadline;n++){
   const {data,error}=await db.rpc("next_awin_catalogue_conversion",{p_slot:(slot+n)%8,p_limit:batch});
   if(error){
    // Persist only fixed categories; never log upstream messages, hints or credentials.
    status=error.code==="57014"?"conversion_queue_timeout":error.code==="42501"?"conversion_queue_permission_denied":error.code==="42883"||error.code==="PGRST202"?"conversion_queue_function_missing":"conversion_queue_unavailable";
    throw Error("queue unavailable");
   }
   let next:ConversionCohort|null;
   try{next=checkedConversionCohort(data,batch);}catch{
    status="conversion_queue_contract_invalid";throw Error("queue contract invalid");
   }
   if(Date.now()>=deadline){
    status="conversion_queue_budget_exhausted";http=503;break;
   }
   if(!next){if(!cohort){status="no_current_unconverted_rows";http=200;}continue;}
   const key=JSON.stringify([next.import_id,next.advertiser,next.feed,next.digest,next.merchant_product_ids.slice().sort()]);
   if(seen.has(key))continue;
   seen.add(key);
   cohort=next;
   processedFeeds.add(cohort.advertiser+":"+cohort.feed);
   selected+=cohort.merchant_product_ids.length;
   status="conversion_stage_failed";
   let result:Awaited<ReturnType<typeof stageLiveAwinCanonicalCandidates>>;
   try{result=await stageLiveAwinCanonicalCandidates(db,{importId:cohort.import_id,advertiser:cohort.advertiser,feed:cohort.feed,digest:cohort.digest,merchantProductIds:cohort.merchant_product_ids,limit:batch});}
   catch{failedCohorts++;continue;}
   accepted+=result.canonicalAccepted;
   eligible+=result.eligible;
   rejected+=result.canonicalRejected;
   status=result.status==="canonical_held"?"canonical_held":result.status==="no_fresh_exact_feed_rows"?"no_fresh_exact_feed_rows":"canonical_conversion_rejected";
   http=status==="canonical_conversion_rejected"?503:200;
   if(http!==200)failedCohorts++;
  }
 }catch{http=503;}
 if(failedCohorts>0){
  if(http===200||status==="conversion_stage_failed"||status==="canonical_conversion_rejected")status="conversion_cohort_failure";
  http=503;
 }
 // Reuse the existing exclusive conversion lease. Never count private assessment
 // as canonical acceptance or displace the ordinary retailer conversion loop.
 if(process.env.PNEUS_COMPACT_PRIVATE_ASSESSMENT_ENABLED==="true"){
  if(http!==200||Date.now()>=deadline-15_000)privateAssessment={status:"deferred"};
  else{
   try{
    privateAssessment=await runPneusCompactPrivateAssessment({transport:createPneusPrivateAssessmentTransport(db),limit:batch});
   }catch{
    // Keep ordinary conversion audit semantics unchanged; expose the isolated
    // private failure separately without upstream error details.
    privateAssessment={status:"private_assessment_failed"};
   }
  }
 }
 const {error:finishError}=await db.from("awin_private_cron_attempts").update({
  state:http===200?"completed":"rejected",outcome_code:status,http_status:http,
  finished_at:new Date().toISOString(),duration_ms:Math.min(3600000,Date.now()-start),
  advertiser_id:processedFeeds.size===1?cohort?.advertiser??null:null,feed_id:processedFeeds.size===1?cohort?.feed??null:null,
  live_verified_rows:selected,canonical_accepted:accepted,
  ...(process.env.PNEUS_COMPACT_PRIVATE_ASSESSMENT_ENABLED==="true"?{pneus_private_assessment:privateAssessment}:{} )
 }).eq("id",attempt).eq("state","started");
 if(finishError)return reply({status:"conversion_audit_unavailable"},503);
 return reply({status,selected,eligible,canonical_accepted:accepted,canonical_rejected:rejected,failed_cohorts:failedCohorts,feeds_processed:processedFeeds.size,private_assessment:privateAssessment,no_direct_publication:true},http);
}
