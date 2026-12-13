import {retailFeedRowLimit} from "../../../../lib/awin/retail-feed-capacity.mjs";
import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "../../../../lib/supabase/admin";
import {sourceIngestionFailures,evaluateSourceControls} from "../../../../lib/pipeline/source-readiness";
import {autoReleaseEligibleAwinOffers} from "../../../../lib/awin/auto-first-publication";
import {POST as runPrivateImport} from "../awin-auto-import/route";
import {selectPortfolioFeed,needsRitCapacityPreflight} from "../../../../lib/awin/portfolio-feed-order";
import {recordPrivateCronAttempt} from "../../../../lib/awin/private-cron-recorder";

export const maxDuration=300;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{
 status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}
});

/** Small, exact-ID retail cohorts for the existing strict physical-product
 * parser. Service contracts, tyres, insurance, travel and Tooled Up full-range
 * streaming stay in their dedicated pipelines. A feed not in the fresh
 * Awin registry cannot be selected for a provider download.
 */
const PAIRS=[
 {advertiser:"101445",feed:"F5142",kind:"Google"},
 {advertiser:"131305",feed:"F5200",kind:"Google"},
 {advertiser:"130141",feed:"F4553",kind:"Google"},
 {advertiser:"101445",feed:"96428",kind:"Awin"},
 {advertiser:"77952",feed:"109051",kind:"Awin"},
 {advertiser:"77952",feed:"109652",kind:"Awin"},
 {advertiser:"77952",feed:"119210",kind:"Awin"},
 {advertiser:"45747",feed:"F1356",kind:"Google"},
 {advertiser:"45747",feed:"109997",kind:"Awin"},
 {advertiser:"736",feed:"48599",kind:"Awin"},
 {advertiser:"77952",feed:"103580",kind:"Awin"},
 {advertiser:"31539",feed:"74135",kind:"Awin"}
] as const;

export async function GET(request:NextRequest){
 const secret=process.env.CRON_SECRET;
 if(!secret||secret.length<16||request.headers.get("authorization")!==`Bearer ${secret}`)
  return reply({error:"Unauthorized"},401);
 return recordPrivateCronAttempt("portfolio_rotation",attemptId=>runRotation(request,attemptId));
}
async function runRotation(request:NextRequest,attemptId:string){
 const secret=process.env.CRON_SECRET;
 if(!secret||secret.length<16||request.headers.get("authorization")!==`Bearer ${secret}`)
  return reply({error:"Unauthorized"},401);
 // Cron uses zero offset. The signed-in owner gateway can pass a bounded
 // ordinal to inspect a different supported feed after a validation failure.
 // The ordinal never supplies a feed URL, advertiser or arbitrary feed ID.
 if(process.env.AWIN_AUTO_IMPORT_ENABLED!=="true")return reply({status:"disabled",private_only:true,no_publication:true});
 const offsetString=new URL(request.url).searchParams.get("offset");
 const offset=offsetString===null?0:Number(offsetString);
 if((offsetString!==null&&!/^(?:[0-9]|10|11)$/.test(offsetString))||
    !Number.isSafeInteger(offset)||offset<0||offset>11)
  return reply({error:"Invalid rotation offset"},400);
 const db=createAdminClient();
 const [{data:source,error:sourceError},{data:controls,error:controlError},
  {data:programmes,error:programmesError},{data:observations,error:observationsError}]=await Promise.all([
  db.from("sources").select("status,sync_enabled,credential_status,connector_key,source_type,metadata").eq("connector_key","awin").maybeSingle(),
  db.from("system_controls").select("control_key,enabled")
   .in("control_key",["global_emergency_stop","source_ingestion"]),
  db.from("affiliate_programs").select("external_account_id,metadata")
   .eq("provider","awin").eq("region","GB"),
  Promise.all(PAIRS.map(pair=>db.from("awin_feed_update_observations")
   .select("advertiser_id,feed_id,feed_format,listed_products,observed_at")
   .eq("advertiser_id",pair.advertiser).eq("feed_id",pair.feed)
   .order("observed_at",{ascending:false}).limit(1))).then(results=>({
    data:results.flatMap(result=>result.data??[]),
    error:results.find(result=>result.error)?.error??null
   })),
 ]);
 if(sourceError||controlError||programmesError||observationsError||!source)
  return reply({status:"source_or_portfolio_unavailable",private_only:true,no_publication:true},503);
 const controlsReady=evaluateSourceControls(controls,!!controlError);
 const pausedMode=source.status==="paused"&&source.sync_enabled===false;
 const activeMode=source.status==="active"&&source.sync_enabled===true&&
  source.credential_status==="ready";
 if((!pausedMode&&!activeMode)||!controlsReady.ingestion)
  return reply({status:"ingestion_disabled_or_source_not_ready",private_only:true,no_publication:true});
 const accepted=new Set((programmes??[]).filter(p=>{
  const m=p.metadata&&typeof p.metadata==="object"&&!Array.isArray(p.metadata)
   ?p.metadata as Record<string,unknown>:{};
  const a=m.owner_joined_accepted_attestation;
  return a&&typeof a==="object"&&!Array.isArray(a)&&
   (a as Record<string,unknown>).membership_status==="accepted";
 }).map(p=>p.external_account_id));
 const now=Date.now(),freshCutoff=now-48*3600_000;
 const available=PAIRS.filter(pair=>{
  // Active-mode staged feeds must pass the same source/advertiser readiness
  // checks as the core importer; unlike old paused-only daily rotation.
  if(activeMode&&sourceIngestionFailures(source,{
   advertiserId:pair.advertiser,
   connectorConfigured:Boolean(process.env.AWIN_PUBLISHER_ID&&process.env.AWIN_DATAFEED_API_KEY)
  }).length)return false;
  if(!accepted.has(pair.advertiser))return false;
  // The disabled large feed may be selected for bounded read-only preflight only.
  const observed=(observations??[]).find(o=>o.advertiser_id===pair.advertiser&&o.feed_id===pair.feed);
  if(!observed||typeof observed.feed_format!=="string"||observed.feed_format.toLowerCase()!==pair.kind.toLowerCase()||!Number.isSafeInteger(Number(observed.listed_products))||Number(observed.listed_products)<1||Number(observed.listed_products)>retailFeedRowLimit(pair.advertiser,pair.feed))return false;
  const checked=Date.parse(observed?.observed_at??"");
  return !!observed&&Number.isFinite(checked)&&checked>=freshCutoff&&checked<=now+300000;
 });
 if(!available.length)return reply({status:"no_current_supported_retail_feeds",
  private_only:true,no_publication:true,eligible:0});
 // Rotate across supported feeds, no client-controlled feed ID, URL or token.
 // Choose the least recently attempted eligible feed using the durable journal.
 // Offset is limited to owner diagnostics; failing feeds do not starve others.
 const histories=await Promise.all(available.map(pair=>db.from("awin_private_cron_attempts")
  .select("advertiser_id,feed_id,started_at,outcome_code").eq("job_key","portfolio_rotation")
  .eq("advertiser_id",pair.advertiser).eq("feed_id",pair.feed)
  .order("started_at",{ascending:false}).limit(1)));
 const historyError=histories.find(result=>result.error)?.error;
 const attempts=histories.flatMap(result=>result.data??[]);
 if(historyError)return reply({status:"portfolio_history_unavailable",private_only:true,no_publication:true},503);
 const selected=selectPortfolioFeed(available,attempts??[],offset);
 if(!selected)return reply({status:"no_current_supported_retail_feeds",private_only:true,no_publication:true});
 const {data:bound,error:bindingError}=await db.from("awin_private_cron_attempts")
  .update({advertiser_id:selected.advertiser,feed_id:selected.feed}).eq("id",attemptId)
  .eq("state","started").select("id").maybeSingle();
 if(bindingError||!bound)return reply({status:"portfolio_attempt_binding_failed",private_only:true,no_publication:true},503);
 const preflightOnly=selected.advertiser==="130141"&&selected.feed==="F4553"&&process.env.AWIN_LUSH_LARGE_FEED_ENABLED!=="true"||needsRitCapacityPreflight(selected,attempts);
 const url=new URL("/api/internal/awin-auto-import",request.url);
 url.searchParams.set("mode",preflightOnly?"preflight":"stage");
 url.searchParams.set("advertiser_id",selected.advertiser);
 url.searchParams.set("feed_id",selected.feed);
 const result=await runPrivateImport(new NextRequest(url,{
  method:"POST",headers:{authorization:`Bearer ${secret}`}
 }));
 let body:Record<string,unknown>={};
 try{const data=await result.json();if(data&&typeof data==="object"&&!Array.isArray(data))body=data;}catch{}
 if(preflightOnly){
  const limit=retailFeedRowLimit(selected.advertiser,selected.feed);
  const count=body.rows;
  const passed=result.ok&&body.status==="preflight_passed"&&body.advertiser_id===selected.advertiser&&body.feed_id===selected.feed&&body.no_database_writes===true&&body.no_publication===true&&typeof count==="number"&&Number.isSafeInteger(count)&&count>0&&count<=limit;
  return reply({status:passed?"retail_capacity_preflight_passed":"retail_capacity_preflight_failed",
   advertiser_id:selected.advertiser,feed_id:selected.feed,validated_rows:passed?count:0,
   failure_kind:!passed&&body.error==="Unsupported or oversized compressed feed"&&typeof body.failure_kind==="string"&&["expanded_size_limit","invalid_compression","invalid_utf8"].includes(body.failure_kind)?body.failure_kind:"unavailable",
   private_only:true,no_publication:true,no_product_writes:true},passed?200:422);
 }
 const canonical=body.canonical&&typeof body.canonical==="object"&&!Array.isArray(body.canonical)
  ?body.canonical as Record<string,unknown>:{};
 const safeCount=(v:unknown,max=5000)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=max?v:0;
 const safeStatus=(v:unknown)=>typeof v==="string"&&/^[a-z_0-9]{1,80}$/.test(v)?v:"unavailable";
 // The importer uses fixed, internal failure messages. Return the structured
 // validation code, rather than the generic "unavailable" shown on HTTP 422.
 const importerReason=safeStatus(body.reason);
 const failureKind=safeStatus(body.failure_kind);
 const safeColumnNames=Array.isArray(body.column_names)?
  body.column_names.filter((v:unknown):v is string=>typeof v==="string"&&
   /^[A-Za-z][A-Za-z0-9_ -]{0,63}$/.test(v)).slice(0,60):[];
 const knownErrorCodes:Record<string,string>={
  "Private batch rejected":"private_batch_rejected",
  "Unsupported or oversized compressed feed":"compressed_feed_invalid_or_oversized",
  "Feed preflight failed; nothing imported":"feed_preflight_failed",
  "Feed format not supported by pilot":"feed_format_unsupported",
  "Awin product download failed":"awin_product_download_failed",
  "Selected active feed missing or ambiguous":"feed_inventory_binding_missing",
  "Exact live feed recheck could not be recorded":"exact_live_recheck_failed",
  "Awin feed credentials not configured":"awin_feed_credentials_unavailable",
  "Advertiser not in canonical accepted membership registry":"accepted_membership_missing"
 };
 const safeError=typeof body.error==="string"?
  knownErrorCodes[body.error]??"import_validation_or_provider_failure":"unknown";
 // A successful, exact authenticated live feed refresh can create HELD
 // canonical offers. A separate bounded release worker independently checks
 // exact SKU/source/photo/price/stock and invokes the atomic release RPC.
 // A failed feed or paused source must never initiate first publication.
 const publication=result.ok&&activeMode&&safeStatus(canonical.status)==="canonical_held"
  ?await autoReleaseEligibleAwinOffers(db,5)
  :{status:"not_attempted",checked:0,approved:0,skipped:0,failed:0};
 const {error:countsError}=await db.from("awin_private_cron_attempts")
  .update({live_verified_rows:safeCount(body.live_verified_rows,retailFeedRowLimit(selected.advertiser,selected.feed)),canonical_accepted:safeCount(canonical.canonicalAccepted)})
  .eq("id",attemptId).eq("state","started");
 if(countsError)return reply({status:"portfolio_attempt_counts_unavailable",private_only:true,no_publication_claim:true},503);
 return reply({status:result.status===202&&body.status==="private_import_resumable"?"private_rotation_resumable":result.ok?"private_rotation_checked":"private_rotation_failed",
  saved_records:safeCount(body.saved_records,retailFeedRowLimit(selected.advertiser,selected.feed)),
  advertiser_id:selected.advertiser,feed_id:selected.feed,
  eligible:available.length,upstream_http_status:result.status,
  importer_status:safeStatus(body.status),importer_error:safeError,
  reason:importerReason,failure_kind:failureKind,
  diagnostic_stage:safeStatus(body.diagnostic_stage),
  detected_delimiter:safeStatus(body.detected_delimiter),
  parsed_rows:safeCount(body.parsed_rows,retailFeedRowLimit(selected.advertiser,selected.feed)),column_names:safeColumnNames,
  live_verified_rows:safeCount(body.live_verified_rows,retailFeedRowLimit(selected.advertiser,selected.feed)),
  canonical_status:safeStatus(canonical.status),
  canonical_accepted:safeCount(canonical.canonicalAccepted),
  private_only:true,accepted_programmes:accepted.size,eligible_retail_feeds:available.length,automatic_publication:publication,
  no_publication:publication.approved===0,source_mode:activeMode?"active":"paused"},result.status);
}
