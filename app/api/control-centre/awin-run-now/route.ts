import {NextRequest,NextResponse} from "next/server";
import {createClient} from "../../../../lib/supabase/server";
import {createAdminClient} from "../../../../lib/supabase/admin";
import {POST as importFeed} from "../../internal/awin-auto-import/route";
import {POST as captureMaster} from "../../internal/awin-tooled-up-snapshot/route";
import {POST as validateMaster} from "../../internal/awin-snapshot-validate/route";
import {GET as reviewShopping} from "../../internal/awin-shopping-auto-review/route";
import {GET as bridgeFreshOffers} from "../../internal/awin-fresh-private-canonical-bridge/route";
import {GET as discoverFeeds} from "../../internal/awin-feed-check/route";
import {GET as runPortfolioRotation} from "../../internal/awin-portfolio-private-rotation/route";
import {GET as probeFeedSchema} from "../../internal/awin-feed-schema-probe/route";
import {GET as tooledUpCohort} from "../../internal/awin-tooled-up-live-cohort/route";
import {GET as importPneus} from "../../internal/awin-pneus-private-import/route";
import {GET as checkTyresUk} from "../../internal/awin-tyres-uk-live-recheck/route";
import {latestTooledUpObservedDigest} from "../../../../lib/awin/tooled-up-observation";

export const maxDuration=300;
const result=(data:unknown,status=200)=>NextResponse.json(data,{
 status,headers:{"Cache-Control":"private, no-store"}
});
const FEEDS:Record<string,readonly [string,string]>={
 petlibro:["77952","103580"],mozillion:["31539","74135"],
 cadbury:["736","48599"],craftbuddy:["45747","F1356"],
 craftbuddy_standard:["45747","109997"],
 lush_lobster:["130141","F4553"],
 rit_concept:["131305","F5200"],
 playpress_google:["101445","F5142"],playpress_standard:["101445","96428"],
 petlibro_sale:["77952","109051"],petlibro_hero:["77952","109652"],
 petlibro_standard:["77952","119210"]
};
const OUTPUT_KEYS=["checked","approved","renewed","failed","explicit_gbp_rows","inferred_gbp_rows","preflight_review","preflight_excluded","preflight_evidence_candidates","saved_records","status","error","reason","failure_kind","diagnostic_stage","detected_delimiter","columns","parsed_rows","rows","records","seen_total","held_total","no_first_publication",
 "advertiser_id","feed_id","currency_source","source_currency_explicit",
 "live_verified_rows","canonical_status","canonical_eligible",
 "metadata_only","joined_feeds","changed_feeds","checked_advertisers","provider_endpoint",
 "eligible","importer_status","importer_error","upstream_http_status",
 "canonical_accepted","canonical_rejected",
 "critical_issues","compressed_bytes","actual_rows","duplicate_product_ids",
 "schema_status","schema_reason","schema_delimiter",
 "recognition_kind","next_action","accepted_feed_count",
 "batch_total","batch_profiled","batch_specialist","batch_quarantined","batch_errors",
 "invalid_price_rows","unverified_affiliate_links","private_only","no_publication",
 "scanned","candidate_rows","matched","live_rechecked","canonical_held","currency_basis","no_first_publication",
 "committed","total","review","excluded","source_rows","source_candidates","live_verified","window_index"] as const;

async function sanitized(response:Promise<Response>,shoppingReview=false){
 const r=await response;
 let payload:unknown;
 try{payload=await r.json();}catch{payload=null;}
 const src=payload&&typeof payload==="object"&&!Array.isArray(payload)
  ?payload as Record<string,unknown>:{};
 const safe:Record<string,string|number|boolean|string[]>={private_only:true,no_publication:true};
 // The internal import worker returns a bounded canonical summary. Expose
 // fixed-key counts and status only, never the raw provider response.
 const canonical=src.canonical&&typeof src.canonical==="object"&&!Array.isArray(src.canonical)
  ?src.canonical as Record<string,unknown>:{};
 const safeCanonicalStatus=canonical.status;
 if(typeof safeCanonicalStatus==="string"&&
    /^[a-z_]{1,80}$/.test(safeCanonicalStatus))safe.canonical_status=safeCanonicalStatus;
 for(const [out,key] of [["canonical_eligible","eligible"],["canonical_accepted","canonicalAccepted"],
  ["canonical_rejected","canonicalRejected"]] as const){
  const value=canonical[key];
  if(typeof value==="number"&&Number.isSafeInteger(value)&&value>=0&&value<=5000)safe[out]=value;
 }
 // Importer preflight already redacts malformed header names. Expose only
 // safe column identifiers for owner-only schema debugging (Cadbury/Google),
 // never row contents, URLs, tokens, or source response bodies.
 if(Array.isArray(src.schema_fields)){
  safe.schema_fields=src.schema_fields.filter((x:unknown):x is string=>
   typeof x==="string"&&["identity","title","price","link","currency","availability"].includes(x));
 }
 if(Array.isArray(src.column_names)){
  safe.column_names=src.column_names.filter((x:unknown):x is string=>
   typeof x==="string"&&/^[A-Za-z][A-Za-z0-9_ -]{0,63}$/.test(x)).slice(0,120);
 }
 for(const key of OUTPUT_KEYS){
  const value=src[key];
  if(typeof value==="boolean"||typeof value==="number"&&Number.isFinite(value))
   safe[key]=value;
  else if(typeof value==="string"&&value.length<=100&&
   /^[a-zA-Z0-9 _-]{1,100}$/.test(value))safe[key]=value;
 }
 // Expose aggregate logical measurements only; never supplier bytes, digests
 // or archive paths. Require the internal preflight's no-write evidence.
 const compact=src.compact_measurement;
 if(r.ok&&src.no_database_writes===true&&src.no_publication===true&&compact&&typeof compact==="object"&&!Array.isArray(compact)){
  const m=compact as Record<string,unknown>;
  if(m.exact_reconstruction===true&&m.no_database_writes===true&&m.retention_authorized===false){
   const keys=["rows","original_payload_bytes","unique_payload_bytes","membership_bytes","modeled_total_bytes","unique_payloads"] as const;
   if(keys.every(k=>typeof m[k]==="number"&&Number.isSafeInteger(m[k])&&Number(m[k])>=0)&&Number(m.rows)>0&&Number(m.original_payload_bytes)>0&&Number(m.modeled_total_bytes)===Number(m.unique_payload_bytes)+Number(m.membership_bytes)){
    for(const k of keys)safe["compact_"+k]=Number(m[k]);
    safe.compact_exact_reconstruction=true;
    safe.compact_physical_storage_verified=false;
   }
  }
 }
 if(shoppingReview){safe.private_only=false;delete safe.no_publication;}
 return result(safe,r.status);
}

/** Authenticated owner-only immediate checks; no public source activation. */
export async function POST(request:NextRequest){
 try{
  const db=await createClient();
  const {data:{user},error:authError}=await db.auth.getUser();
  if(authError||!user)return result({error:"Sign in required"},401);
  const {data:role,error:roleError}=await db.from("user_roles")
   .select("role").eq("user_id",user.id).maybeSingle();
  if(roleError||role?.role!=="owner")return result({error:"Owner permission required"},403);
  const origin=request.headers.get("origin");
  if(!origin||new URL(origin).origin!==new URL(request.url).origin)
   return result({error:"Same origin required"},403);
  if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
   return result({error:"JSON required"},415);
  if(new URL(request.url).search||Number(request.headers.get("content-length")??0)>256)
   return result({error:"Invalid request"},400);
  const raw=await request.text();
  if(raw.length>256)return result({error:"Request too long"},413);
  const body=JSON.parse(raw) as Record<string,unknown>;
  if(!body||typeof body!=="object"||Array.isArray(body)||
   Object.keys(body).some(key=>!["task","confirm","step"].includes(key))||
   typeof body.task!=="string")return result({error:"Invalid task"},400);
  const task=body.task;
  const parts=task.split("_");
  const action=parts.pop();
  const merchant=parts.join("_");
  const pair=Object.prototype.hasOwnProperty.call(FEEDS,merchant)?FEEDS[merchant]:null;
  const isCompact=!!pair&&action==="compact";
  const isPilot=!!pair&&(action==="preflight"||action==="stage"||isCompact);
  const isTooledUp=merchant==="tooled_up"&&(action==="snapshot"||action==="validate"||action==="cohort");
  const isPneus=task==="pneus_import";
  const isTyresUk=task==="tyres_uk_recheck";
  const isBridge=task==="canonical_bridge";
  const isShoppingReview=task==="shopping_review";
  const isInventory=task==="all_feeds_check";
  const isPortfolio=task==="portfolio_stage_next";
  const isSchemaProbe=task==="portfolio_schema_probe_next";
  const isBatchProbe=task==="portfolio_schema_probe_batch";
  const step=body.step;
  if(isPortfolio){
   if(!Number.isSafeInteger(step)||typeof step!=="number"||step<0||step>11)
    return result({error:"Invalid bounded rotation step"},400);
  }else if(step!==undefined)return result({error:"Unexpected rotation step"},400);
  if(!isShoppingReview&&!isPilot&&!isTooledUp&&!isPneus&&!isTyresUk&&!isBridge&&!isInventory&&!isPortfolio&&!isSchemaProbe&&!isBatchProbe)return result({error:"Task not approved"},403);
  if(action==="preflight"||isCompact||isInventory||isSchemaProbe||isBatchProbe){
   if(body.confirm!==undefined)return result({error:"Unexpected confirmation"},400);
  }else if(body.confirm!==(isShoppingReview?"review-eligible-shopping":"private-only-"+task))
   return result({error:"Explicit private confirmation required"},400);
  const secret=process.env.CRON_SECRET;
  if(!secret||secret.length<16)return result({error:"Importer unavailable"},503);
  const auth={authorization:`Bearer ${secret}`};
  if(isTyresUk){
   const url=new URL("/api/internal/awin-tyres-uk-live-recheck",request.url);
   return sanitized(checkTyresUk(new NextRequest(url,{method:"GET",headers:auth})));
  }
  if(isPneus){
   const url=new URL("/api/internal/awin-pneus-private-import",request.url);
   return sanitized(importPneus(new NextRequest(url,{method:"GET",headers:auth})));
  }
  if(isInventory){
   const url=new URL("/api/internal/awin-feed-check",request.url);
   return sanitized(discoverFeeds(new NextRequest(url,{method:"GET",headers:auth})));
  }
  if(isBatchProbe){
   const attempts:Record<string,number>={schema_profiled:0,recognised_specialist_route:0,
    schema_probe_quarantined:0,other:0};
   const pairs:string[]=[];
   for(let i=0;i<5;i++){
    const url=new URL("/api/internal/awin-feed-schema-probe",request.url);
    url.searchParams.set("offset","next");
    const response=await probeFeedSchema(new NextRequest(url,{method:"GET",headers:auth}));
    let data:Record<string,unknown>={};
    try{data=await response.json() as Record<string,unknown>;}catch{}
    const status=typeof data.status==="string"?data.status:"other";
    if(status==="profile_recording_failed"||status==="registry_or_profile_ledger_unavailable"||
       status==="credentials_unavailable"||status==="no_accepted_feed_observations")break;
    attempts[Object.prototype.hasOwnProperty.call(attempts,status)?status:"other"]++;
    if(typeof data.advertiser_id==="string"&&typeof data.feed_id==="string")
     pairs.push(data.advertiser_id+":"+data.feed_id);
   }
   return result({status:"private_schema_batch_completed",batch_total:pairs.length,
    batch_profiled:attempts.schema_profiled,batch_specialist:attempts.recognised_specialist_route,
    batch_quarantined:attempts.schema_probe_quarantined,batch_errors:attempts.other,
    private_only:true,no_publication:true});
  }
  if(isSchemaProbe){
   const url=new URL("/api/internal/awin-feed-schema-probe",request.url);
   url.searchParams.set("offset","next");
   return sanitized(probeFeedSchema(new NextRequest(url,{method:"GET",headers:auth})));
  }
  if(isPortfolio){
   const url=new URL("/api/internal/awin-portfolio-private-rotation",request.url);
   url.searchParams.set("offset",String(step));
   return sanitized(runPortfolioRotation(new NextRequest(url,{method:"GET",headers:auth})));
  }
  if(isShoppingReview){
   const url=new URL("/api/internal/awin-shopping-auto-review",request.url);
   return sanitized(reviewShopping(new NextRequest(url,{method:"GET",headers:auth})),true);
  }
  if(isBridge){
   const url=new URL("/api/internal/awin-fresh-private-canonical-bridge",request.url);
   return sanitized(bridgeFreshOffers(new NextRequest(url,{method:"GET",headers:auth})));
  }
  if(pair){
   const [advertiser,feed]=pair;
   const url=new URL("/api/internal/awin-auto-import",request.url);
   url.searchParams.set("mode",isCompact?"preflight":action!);
   if(isCompact)url.searchParams.set("compact_measurement","1");
   url.searchParams.set("advertiser_id",advertiser);
   url.searchParams.set("feed_id",feed);
   return sanitized(importFeed(new NextRequest(url,{method:"POST",headers:auth})));
  }
  if(task==="tooled_up_cohort"){
   const url=new URL("/api/internal/awin-tooled-up-live-cohort",request.url);
   return sanitized(tooledUpCohort(new NextRequest(url,{method:"GET",headers:auth})));
  }
  if(action==="snapshot"){
   const url=new URL("/api/internal/awin-tooled-up-snapshot",request.url);
   return sanitized(captureMaster(new NextRequest(url,{method:"POST",headers:auth})));
  }
  // Owner validation selects ONLY the server-recorded current Awin download.
  // Reusing an older identical immutable object cannot falsify its timestamp.
  const admin=createAdminClient();
  const latest=await latestTooledUpObservedDigest(admin);
  if(!latest)return result({status:"no_recent_authenticated_feed_observation",
   private_only:true,no_publication:true});
  const url=new URL("/api/internal/awin-snapshot-validate",request.url);
  return sanitized(validateMaster(new NextRequest(url,{
   method:"POST",headers:{...auth,"content-type":"application/json"},
   body:JSON.stringify({snapshot_sha256:latest.snapshot_sha256})
  })));
 }catch{
  return result({error:"Owner private task unavailable"},503);
 }
}
