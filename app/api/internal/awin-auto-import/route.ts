import {retailFeedRowLimit,ritExpandedFeedLimit} from "../../../../lib/awin/retail-feed-capacity.mjs";
import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "../../../../lib/supabase/admin";

import {csvRowsFromChunks} from "../../../../lib/feed-imports/stream-csv";
import {identifyFormat,prepareGeneralBatch} from "../../../../lib/feed-imports/general-awin-large";
import {createAwinCompactMeasurement} from "../../../../lib/feed-imports/compact-awin-measurement.mjs";
import {approvedAwinDownloadUrl} from "../../../../lib/awin/approved-feed-url";
import {currentCurrencyEvidence,privateImportProvenance,recheckedImageEvidence,type PilotCurrencySource} from "../../../../lib/awin/private-import-provenance";
import {normalizePilotAwinFeed} from "../../../../lib/awin/pilot-feed-normalizer";
import {profileAwinHeader} from "../../../../lib/awin/feed-schema-profile.mjs";
import {mozillionPhysicalFeedAllowed} from "../../../../lib/awin/mozillion-feed-types";
import {activeOwnerAwinAttestation,evaluateSourceControls,sourceIngestionFailures} from "../../../../lib/pipeline/source-readiness";
import {awinRecheckLimit,awinVerificationTimeAvailable} from "../../../../lib/awin/recheck-budget";
import {stageLiveAwinCanonicalCandidates} from "../../../../lib/awin/private-live-canonical-stage";


export const maxDuration=300;

/** Explicit physical-product pilot only. Never auto-fetch plan, parking, insurance,
 * contract, tyre fitting, or certification feeds until category-specific adapters exist. */
const approvedFeedPairs=new Map([
 ["77952:103580","Petlibro UK products"],
 ["31539:74135","Mozillion SIM-free phones"],
 ["736:48599","Cadbury Gifts Direct UK shopping feed (private only)"],
 ["45747:F1356","Craft Buddy Google-retail feed (private only)"],
 ["45747:109997","Craft Buddy standard retail feed (private only)"],
 ["130141:F4553","Lush Lobster Google large retail feed (private only)"],
 ["131305:F5200","Rit Concept Google retail feed (private only)"],
 ["101445:F5142","PlayPress Toys UK Google retail feed (private only)"],
 ["101445:96428","PlayPress Toys UK standard retail feed (private only)"],
 ["77952:109051","Petlibro UK sale feed (private only)"],
 ["77952:109652","Petlibro UK hero products (private only)"],
 ["77952:119210","Petlibro UK standard feed (private only)"],
]);
const MAX_LIST_BYTES=2_500_000,MAX_COMPRESSED=3_000_000,MAX_DECOMPRESSED=12_000_000;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const sourceDigest=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");

/** The global stop must halt private staging too, not just public publication. */
async function privateStagingAllowed(db:ReturnType<typeof createAdminClient>){
 const {data,error}=await db.from("system_controls")
  .select("control_key,enabled")
  .in("control_key",["source_ingestion","deal_publishing","global_emergency_stop"]);
 return evaluateSourceControls(data,!!error).ingestion;
}

/** Read-only compact pilot evidence. Re-read the exact source and accepted
 * membership rather than trusting a stale preflight or caller-supplied flags.
 * A fresh feed digest is NOT a durable archive or write authorization. */
async function compactPreflightSourceAllowed(db:ReturnType<typeof createAdminClient>,sourceId:string,advertiser:string,connectorConfigured:boolean){
 const [{data:current,error:sourceError},{data:programme,error:programmeError},{data:controls,error:controlError}]=await Promise.all([
  db.from("sources").select("id,metadata,status,sync_enabled,credential_status,connector_key,source_type").eq("id",sourceId).eq("connector_key","awin").maybeSingle(),
  db.from("affiliate_programs").select("metadata").eq("provider","awin").eq("region","GB").eq("external_account_id",advertiser).maybeSingle(),
  db.from("system_controls").select("control_key,enabled").in("control_key",["source_ingestion","global_emergency_stop"])
 ]);
 if(sourceError||programmeError||controlError||!current||!programme||!connectorConfigured||current.credential_status!=="ready")return false;
 if(!controls||controls.length!==2||new Set(controls.map(x=>x.control_key)).size!==2||!evaluateSourceControls(controls).ingestion)return false;
 const meta=programme.metadata&&typeof programme.metadata==="object"&&!Array.isArray(programme.metadata)?programme.metadata as Record<string,unknown>:{};
 const accepted=meta.owner_joined_accepted_attestation;
 if(!accepted||typeof accepted!=="object"||Array.isArray(accepted)||(accepted as Record<string,unknown>).membership_status!=="accepted")return false;
 return (current.status==="paused"&&current.sync_enabled===false)||
  sourceIngestionFailures(current,{advertiserId:advertiser,connectorConfigured}).length===0;
}

/** A fresh authenticated download matched an ALREADY completed immutable
 * feed digest. Record a new observation ONLY for exact, unchanged GBP/stocked
 * product rows and VERIFIED own-publisher links; never rewrite created_at,
 * historic price or approval. Recheck the least recently verified eligible rows.
 */
async function attestUnchangedLiveRows(
 db:ReturnType<typeof createAdminClient>,runId:string,advertiser:string,
 feed:string,header:string[],rows:string[][],digest:string,
 ownerApprovedImages:boolean,ownerApprovedDescriptions:boolean,currencySource:PilotCurrencySource,
 importDeadline:number
){
 // This feed provides neither explicit currency nor stock. Never create live evidence from it.
 if(currencySource==="playpress_uk_programme_gbp_private_only"||(advertiser==="45747"&&feed==="109997"))return [];
 const idPos=header.indexOf(header.includes("merchant_product_id")?"merchant_product_id":"id");
 if(idPos<0||!/^[a-f0-9]{64}$/.test(digest))throw Error("unbound_live_recheck");
 const originals=new Map(rows.map(r=>[r[idPos]?.trim(),r]));
 const budget=awinRecheckLimit(process.env.AWIN_PRIVATE_RECHECK_LIMIT);
 const verificationTimeAvailable=()=>awinVerificationTimeAvailable(importDeadline);
 const windowSize=300;
 const maxPages=4;
 const eligibleRows=[];
 // Fetch a bounded oldest-first cohort before writing any verification timestamps.
 // Offset pagination is safe against this worker's own updates because all reads
 // finish before writes; other workers can only reduce coverage, not bypass parity.
 for(let page=0;page<maxPages;page++){
  if(!verificationTimeAvailable())return [];
  const {data:stored,error}=await db.from("feed_import_records")
   .select("id,import_id,merchant_product_id,title,price,currency,status,metadata,reviewed_at")
   .eq("import_id",runId).eq("merchant_id",advertiser).eq("status","review")
   .is("reviewed_at",null).eq("currency","GBP")
   .eq("metadata->>tracking_link_verified","true")
   .in("metadata->>availability",["in_stock","instock","available","low_stock","limited","in stock","low stock"])
   .order("metadata->>live_feed_verified_at",{ascending:true,nullsFirst:true})
   .order("merchant_product_id",{ascending:true}).order("id",{ascending:true})
   .range(page*windowSize,(page+1)*windowSize-1);
  if(error)throw Error("live_recheck_private_rows_unavailable");
  eligibleRows.push(...(stored??[]));
  if(!stored||stored.length<windowSize)break;
 }
 // For the two expanding retailers, a new digest must not reset coverage.
 // Consult only bounded exact candidate SKUs using the existing merchant/SKU
 // review index. No historical row is renewed or changed by this read.
 if((advertiser==="131305"&&feed==="F5200")||(advertiser==="130141"&&feed==="F4553")){
  const candidateSkus=[...new Set(eligibleRows.map(row=>row.merchant_product_id))];
  const previouslyVerified=new Set<string>();
  const pending:string[][]=[];
  for(let i=0;i<candidateSkus.length;i+=100)pending.push(candidateSkus.slice(i,i+100));
  let historyQueries=0;
  while(pending.length){
   const batch:string[]=pending.shift()!;
   if(++historyQueries>48)throw Error("live_recheck_coverage_history_unavailable");
   if(!verificationTimeAvailable()||!(await privateStagingAllowed(db))||!verificationTimeAvailable())return [];
   const {data:history,error:historyError}=await db.from("feed_import_records")
    .select("merchant_product_id")
    .eq("merchant_id",advertiser).eq("status","review").is("reviewed_at",null)
    .eq("metadata->>feed_id",feed)
    .eq("metadata->>live_feed_verification","exact_authenticated_feed_digest_rechecked")
    .in("merchant_product_id",batch).limit(1000);
   // A truncated history cannot establish an unseen SKU. Fail closed instead
   // of claiming coverage from an incomplete read.
   if(historyError||!history||history.some(row=>!batch.includes(row.merchant_product_id)))throw Error("live_recheck_coverage_history_unavailable");
   if(history.length>=1000&&batch.length>1){
    const middle=Math.ceil(batch.length/2);
    pending.unshift(batch.slice(0,middle),batch.slice(middle));
    continue;
   }
   // A singleton needs only positive existence, not a complete observation count.
   for(const row of history)previouslyVerified.add(row.merchant_product_id);
  }
  // Stable sort retains the existing oldest-first order inside both groups.
  eligibleRows.sort((a,b)=>Number(previouslyVerified.has(a.merchant_product_id))-Number(previouslyVerified.has(b.merchant_product_id)));
 }
 const now=new Date().toISOString();
 const verifiedSkus:string[]=[];
 if(!(await privateStagingAllowed(db)))return verifiedSkus;
 const seenIds=new Set<string>();
 const successfulSkus=new Set<string>();
 for(const old of eligibleRows){
  if(!verificationTimeAvailable())break;
  if(seenIds.has(old.id))continue;
  if(successfulSkus.has(old.merchant_product_id))continue;
  seenIds.add(old.id);
  if(verifiedSkus.length>0&&verifiedSkus.length%10===0&&!(await privateStagingAllowed(db)))break;
  const cells=originals.get(old.merchant_product_id);
  if(!cells)continue;
  const next=prepareGeneralBatch(advertiser,feed,header,[cells])[0];
  const availability=String(next.metadata.availability??"").toLowerCase().replace(/[\s-]+/g,"_");
  if(next.status!=="review"||!next.metadata.verified_awin_deep_link||
    !["in_stock","instock","available","low_stock","limited"].includes(availability)||
    next.title!==old.title||next.currency!=="GBP"||old.currency!=="GBP"||
    Number(next.price)!==Number(old.price))continue;
  const existing=old.metadata&&typeof old.metadata==="object"&&!Array.isArray(old.metadata)
   ?old.metadata as Record<string,unknown>:{};
  if(existing.feed_id!==feed)continue;
  if(!verificationTimeAvailable())break;
  const {data:changed,error:updateError}=await db.from("feed_import_records")
   .update({metadata:{...existing,
     verified_awin_deep_link:next.metadata.verified_awin_deep_link,
     tracking_link_verified:true,
     live_feed_verified_at:now,
     live_feed_digest:digest,
     live_feed_verification:"exact_authenticated_feed_digest_rechecked",
     availability:next.metadata.availability,
     ...currentCurrencyEvidence(currencySource,next.currency),
     // Preserve only clean prose from this exact authenticated current feed.
     // A separate dated merchant-text rights flag is required for public use.
     source_catalogue_fields:next.metadata.source_catalogue_fields,
     source_catalogue_verified_digest:digest,
     source_catalogue_rights_confirmed:ownerApprovedDescriptions,
     source_description:next.metadata.source_description??null,
     source_description_verified_digest:next.metadata.source_description?digest:null,
     source_description_rights_confirmed:ownerApprovedDescriptions&&
      typeof next.metadata.source_description==="string",
     ...recheckedImageEvidence(ownerApprovedImages,next.metadata.supplied_image_gallery)
   }})
   .eq("id",old.id).eq("import_id",runId)
   .eq("merchant_product_id",old.merchant_product_id)
   .eq("price",next.price).eq("currency","GBP")
   .is("reviewed_at",null).select("id").maybeSingle();
  if(updateError)throw Error("live_recheck_private_update_failed");
  if(changed?.id){successfulSkus.add(old.merchant_product_id);verifiedSkus.push(old.merchant_product_id);}
  if(verifiedSkus.length>=budget)break;
 }
 return verifiedSkus;
 }

async function boundedResponse(response:Response,max:number){
 if(!response.ok)throw Error("upstream_http_"+response.status);
 if(!response.body)throw Error("empty_upstream_body");
 const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{
  while(true){
   const next=await reader.read();if(next.done)break;
   size+=next.value.length;
   if(size>max)throw Error("source_size_limit");
   chunks.push(next.value);
  }
 }finally{await reader.cancel().catch(()=>{});}
 const bytes=new Uint8Array(size);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 return bytes;
}

async function* parseRows(text:string,delimiter=",",maxColumns=120){
 yield* csvRowsFromChunks((async function*(){yield text;})(),delimiter,maxColumns);
}
async function getInventory(key:string,publisher:string){
 const urls=[
  `https://ui.awin.com/productdata-darwin-download/publisher/${publisher}/${encodeURIComponent(key)}/1/feedList`,
  `https://productdata.awin.com/datafeed/list/apikey/${encodeURIComponent(key)}`,
 ];
 let failure="network_or_invalid_inventory";
 for(const url of urls){
  try{
   const response=await fetch(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
   const bytes=await boundedResponse(response,MAX_LIST_BYTES);
   const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
   const rows:string[][]=[];for await(const row of parseRows(text))rows.push(row);
   if(rows.length<2||rows.length>5001)throw Error("invalid_inventory");
   const header=rows[0].map(x=>x.trim());
   for(const name of ["Advertiser ID","Membership Status","Feed ID","Datafeed Format","URL"]){
    if(!header.includes(name))throw Error("invalid_inventory");
   }
   return {header,rows:rows.slice(1)};
  }catch(e){failure=e instanceof Error&&/^upstream_http_\d+$/.test(e.message)?e.message:"network_or_invalid_inventory";}
 }
 throw Error(failure);
}

export async function POST(request:NextRequest){
 const importDeadline=Date.now()+210_000;
 const secret=process.env.CRON_SECRET;
 if(!secret||secret.length<16||request.headers.get("authorization")!==`Bearer ${secret}`)
  return reply({error:"Unauthorized"},401);
 const url=new URL(request.url);
 const preflight=request.method==="POST"&&url.searchParams.get("mode")==="preflight";
 // One manually authenticated, feed-specific staging action is independent
 // of the automatic scheduling flag. It cannot publish or activate cron.
 const manualStage=request.method==="POST"&&url.searchParams.get("mode")==="stage"&&
  approvedFeedPairs.has((url.searchParams.get("advertiser_id")??"")+":"+
   (url.searchParams.get("feed_id")??""));
 if(request.method==="POST"&&!preflight&&!manualStage)
  return reply({error:"Choose preflight or an allowlisted private staging feed"},400);
 if(!preflight&&!manualStage&&process.env.AWIN_AUTO_IMPORT_ENABLED!=="true")
  return reply({status:"disabled",private_only:true,required_setting:"AWIN_AUTO_IMPORT_ENABLED"});
 const key=process.env.AWIN_DATAFEED_API_KEY??"";
 const publisher=process.env.AWIN_PUBLISHER_ID??"";
 if(!/^[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[0-9]{3,15}$/.test(publisher))
  return reply({error:"Awin feed credentials not configured"},503);
 const scheduled=request.method==="GET";
 const pilotKeys=Array.from(approvedFeedPairs.keys());
 const scheduledPair=pilotKeys[Math.floor(Date.now()/86400000)%pilotKeys.length];
 const advertiser=scheduled?scheduledPair.split(":")[0]:(url.searchParams.get("advertiser_id")??"");
 const feed=scheduled?scheduledPair.split(":")[1]:(url.searchParams.get("feed_id")??"");
 if(!approvedFeedPairs.has(advertiser+":"+feed))
  return reply({error:"Feed not approved for physical-product auto import"},403);
 const db=createAdminClient();
 const {data:source,error:sourceError}=await db.from("sources")
  .select("id,metadata,status,sync_enabled,credential_status,connector_key,source_type").eq("connector_key","awin").maybeSingle();
 if(sourceError||!source)return reply({error:"Awin source registry unavailable"},503);
 // The accepted membership registry is canonical: source.metadata roster
 // predates newly joined advertisers such as PlayPress.
 const {data:programme,error:programmeError}=await db.from("affiliate_programs")
  .select("programme_name,metadata").eq("provider","awin").eq("region","GB")
  .eq("external_account_id",advertiser).maybeSingle();
 const pmeta=programme?.metadata&&typeof programme.metadata==="object"&&!Array.isArray(programme.metadata)
  ?programme.metadata as Record<string,unknown>:{};
 const accepted=pmeta.owner_joined_accepted_attestation;
 const ownerApprovedImages=activeOwnerAwinAttestation(source)&&pmeta.publication_approved===true;
 // No merchant inherits text republication rights from programme acceptance,
 // an image licence, or generic feed access. Explicit owner evidence is needed.
 const ownerApprovedDescriptions=ownerApprovedImages&&pmeta.product_description_rights_verified===true;
 if(programmeError||!programme||!accepted||typeof accepted!=="object"||
  Array.isArray(accepted)||(accepted as Record<string,unknown>).membership_status!=="accepted")
  return reply({error:"Advertiser not in canonical accepted membership registry"},403);
 // Private staging is valid while globally paused. After authorised activation,
 // allow it to keep refreshing ONLY if the same source and advertiser evidence
 // required by the canonical pipeline passes. Both paths remain PRIVATE ONLY.
 const safelyPaused=source.status==="paused"&&source.sync_enabled===false;
 const safelyActive=source.status==="active"&&source.sync_enabled===true&&
  sourceIngestionFailures(source,{
   advertiserId:advertiser,connectorConfigured:Boolean(key&&publisher)
  }).length===0;
 if(!safelyPaused&&!safelyActive)
  return reply({error:"Awin source cannot safely stage this advertiser's private feed"},409);
 // A paused Awin source is intentional for private staging; the owner global
 // emergency stop and ingestion switch still govern all product-row writes.
 if(!preflight&&!(await privateStagingAllowed(db)))
  return reply({error:"Private import stopped by global ingestion controls",private_only:true},423);
 // This worker can stage while the general Awin source is paused. It NEVER
 // changes source controls, publication permissions, offers or products.
 const compactRequested=preflight&&url.searchParams.get("compact_measurement")==="1";
 if(compactRequested&&!(await compactPreflightSourceAllowed(db,source.id,advertiser,Boolean(key&&publisher))))
  return reply({error:"Compact preflight source controls denied",private_only:true,no_database_writes:true,no_publication:true},423);
 const {data:owner,error:ownerError}=await db.from("user_roles")
  .select("user_id").eq("role","owner").limit(2);
 if(ownerError||!owner||owner.length!==1)return reply({error:"Unique owner attribution unavailable"},503);
 let list:Awaited<ReturnType<typeof getInventory>>;
 try{list=await getInventory(key,publisher);}
 catch(e){return reply({error:"Feed inventory fetch failed",failure_kind:e instanceof Error?e.message:"unknown"},502);}
 const idx=(name:string)=>list.header.indexOf(name);
 const matches=list.rows.filter(row=>row.length===list.header.length&&
  row[idx("Advertiser ID")]?.trim()===advertiser&&row[idx("Feed ID")]?.trim()===feed&&
  row[idx("Membership Status")]?.trim().toLowerCase()==="active");
 if(matches.length!==1)return reply({error:"Selected active feed missing or ambiguous"},409);
 const feedRow=matches[0];
 if(advertiser==="31539"&&!mozillionPhysicalFeedAllowed(advertiser,feed,
   feedRow[idx("Feed Name")]??""))
  return reply({error:"Mozillion non-handset or renamed feed blocked from physical import"},422);
 if(!((/^(F1356|F5142|F5200|F4553)$/.test(feed)&&
  /^google$/i.test(feedRow[idx("Datafeed Format")]?.trim()??""))||
  (!/^(F1356|F5142|F5200|F4553)$/.test(feed)&&
   /^(awin|standard)$/i.test(feedRow[idx("Datafeed Format")]?.trim()??""))))
  return reply({error:"Feed format not supported by pilot"},422);
 const largeLush=advertiser==="130141"&&feed==="F4553";
 if(largeLush&&!preflight&&process.env.AWIN_LUSH_LARGE_FEED_ENABLED!=="true")return reply({status:"large_feed_disabled",private_only:true},409);
 let downloaded:Uint8Array,filename:string;
 try{
  const downloadUrl=approvedAwinDownloadUrl(feedRow[idx("URL")]??"",key,feed,publisher);
  const fetched=await fetch(downloadUrl,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
  downloaded=await boundedResponse(fetched,largeLush?12_000_000:MAX_COMPRESSED);
  filename="";
 }catch(e){
  const message=e instanceof Error?e.message:"";
  const failureKind=/^upstream_http_(?:4\d\d|5\d\d)$/.test(message)?message:
   message==="feed_binding_mismatch"?"feed_binding_mismatch":
   message==="unsafe_feed_url"?"unsafe_feed_url":
   message==="invalid_feed_binding"?"invalid_feed_binding":
   message==="source_size_limit"?"source_size_limit":"fetch_or_validation";
  return reply({error:"Awin product download failed",failure_kind:failureKind},502);
 }
 const expandedLimit=ritExpandedFeedLimit(advertiser,feed)??(largeLush?64_000_000:MAX_DECOMPRESSED);
 let decodeStage:"expand"|"utf8"="expand";
 let digest:string;
 let csv:string;
 try{
  const isGzip=downloaded[0]===0x1f&&downloaded[1]===0x8b;
  const plain=isGzip?gunzipSync(downloaded,{maxOutputLength:expandedLimit}):downloaded;
  if(plain.length>expandedLimit)throw Error("too_large");
  decodeStage="utf8";
  csv=new TextDecoder("utf-8",{fatal:true}).decode(plain);
  digest=sourceDigest(plain);
  filename="AUTO__"+digest.slice(0,32)+".csv.gz";
 }catch(error){
  const code=error&&typeof error==="object"&&"code" in error?error.code:null;
  const failure_kind=decodeStage==="utf8"?"invalid_utf8":code==="ERR_BUFFER_TOO_LARGE"||(error instanceof Error&&error.message==="too_large")?"expanded_size_limit":"invalid_compression";
  return reply({error:"Unsupported or oversized compressed feed",failure_kind},422);
 }
 let header:string[]|null=null;let rows:string[][]=[];
 let rawColumnCount=0;
 let preflightReview=0,preflightExcluded=0,preflightEligibleEvidence=0;
 const compactMeasure=compactRequested?createAwinCompactMeasurement(advertiser,feed):null;
 let currencySource:PilotCurrencySource="feed_column";
 let parseStage:"header"|"rows"|"normalize"|"validate"="header";
 let detectedDelimiter:"comma"|"tab"|"semicolon"|"pipe"="comma";
 try{
  const profile=profileAwinHeader(csv);
  const delimiter=profile.delimiter==="tab"?"\t":profile.delimiter==="semicolon"?";":profile.delimiter==="pipe"?"|":",";
  detectedDelimiter=delimiter==="\t"?"tab":delimiter===";"?"semicolon":delimiter==="|"?"pipe":"comma";
  // Only the approved Mozillion SIM-free feed may be parsed with up to 256
  // raw columns. All rows are projected to <=120 validated fields before staging.
  const rawColumnBound=(advertiser==="31539"&&feed==="74135")||
   ((advertiser==="45747"&&feed==="F1356")||
    (advertiser==="101445"&&feed==="F5142")||(advertiser==="131305"&&feed==="F5200")||largeLush)?256:120;
  for await(const row of parseRows(csv,delimiter,rawColumnBound)){
   if(!header){header=row.map(v=>v.trim());rawColumnCount=header.length;parseStage="rows";}
   else{
    if(row.length!==header.length)throw Error("invalid_fields");
    rows.push(row);if(rows.length>retailFeedRowLimit(advertiser,feed))throw Error("too_many_rows");
   }
  }
  if(!header||!rows.length)throw Error("empty_feed");
  parseStage="normalize";
  const normalized=normalizePilotAwinFeed(advertiser,feed,header,rows);
  header=normalized.header;rows=normalized.rows;currencySource=normalized.currencySource;
  parseStage="validate";
  // Validate *all* rows before a single write; unsupported feeds remain untouched.
  for(let i=0;i<rows.length;i+=250){
   const batch=prepareGeneralBatch(advertiser,feed,header,rows.slice(i,i+250));
   if(preflight)for(const row of batch){
    compactMeasure?.add(row);
    if(row.status!=="review"){preflightExcluded++;continue;}
    preflightReview++;
    const availability=String(row.metadata.availability??"").toLowerCase().replace(/[\s-]+/g,"_");
    if(currencySource==="feed_column"&&row.currency==="GBP"&&Number(row.price)>0&&row.metadata.tracking_link_verified===true&&row.metadata.listing_kind==="physical_product"&&row.metadata.image_present===true&&["in_stock","instock","available","low_stock","limited"].includes(availability))preflightEligibleEvidence++;
   }
  }
  const ids=new Set<string>();
  const idPosition=header.indexOf(header.includes("merchant_product_id")?"merchant_product_id":"id");
  for(const row of rows){
   const identity=row[idPosition]?.trim();
   if(ids.has(identity))throw Error("duplicate_identity_across_batches");
   ids.add(identity);
  }
 }catch(e){
  // Header IDENTIFIERS, not product rows, are safe for the authenticated
  // owner diagnostic even when the private stage fails. Sanitize every value:
  // never return provider bodies, signed URLs or sample product values.
  const safeHeaderNames=header?header.slice(0,120).map(name=>
   /^[A-Za-z][A-Za-z0-9_ -]{0,63}$/.test(name)?name:"[redacted]"
  ):undefined;
  const schemaProfile=profileAwinHeader(csv);
  const message=e instanceof Error?e.message:"";
  const code=message.startsWith("Unsupported feed format")?"unsupported_columns":
   message==="Incomplete quoted CSV field"?"unterminated_csv_quote":
   message==="Unexpected character after closing quote"?"invalid_csv_quote":
   (message==="CSV column count exceeds 120"||message==="CSV column count exceeds 256")?"csv_column_limit":
   message==="CSV field or row exceeds size limit"?"csv_field_or_column_limit":
   message==="CSV field exceeds 10,000 characters"?"csv_field_size_limit":
   message==="empty_feed"?"empty_feed":
   message==="invalid_fields"?"inconsistent_row_columns":
   message==="too_many_rows"?"row_limit":
   message==="cadbury_uk_schema_mismatch"?"cadbury_uk_schema_mismatch":
   message==="cadbury_uk_feed_identity_mismatch"?"cadbury_uk_feed_identity_mismatch":
   message==="petlibro_feed_identity_mismatch"?"petlibro_feed_identity_mismatch":
   message==="google_retail_feed_identity_mismatch"?"google_retail_feed_identity_mismatch":
   message==="google_retail_advertiser_mismatch"?"google_retail_advertiser_mismatch":
   message==="invalid_google_retail_required_columns"?"invalid_google_retail_required_columns":
   message==="invalid_google_retail_columns"?"invalid_google_retail_columns":
   message==="duplicate_identity_across_batches"?"duplicate_identity_across_batches":
   "validation_failed";
  return reply({error:"Feed preflight failed; nothing imported",
   reason:code,columns:header?.length??0,column_names:safeHeaderNames,
   diagnostic_stage:parseStage,detected_delimiter:detectedDelimiter,
   parsed_rows:rows.length,
   schema_status:schemaProfile.status,schema_reason:schemaProfile.reason,
   schema_fields:schemaProfile.fields,
   schema_delimiter:schemaProfile.delimiter,
   no_database_writes:true,no_publication:true},422);
 }
 const name=programme.programme_name;
 if(!name)return reply({error:"Unrecognised advertiser"},403);
 if(compactRequested&&!(await compactPreflightSourceAllowed(db,source.id,advertiser,Boolean(key&&publisher))))
  return reply({error:"Compact preflight source controls changed",private_only:true,no_database_writes:true,no_publication:true},423);
 let compactResult;
 if(compactMeasure){
  try{compactResult=compactMeasure.finish(rows.length);}
  catch{return reply({error:"Compact measurement reconciliation failed",private_only:true,no_database_writes:true,no_publication:true},422);}
 }
 if(preflight)return reply({status:"preflight_passed",advertiser_id:advertiser,feed_id:feed,
  source_format:identifyFormat(header!),columns:header!.length,source_columns:rawColumnCount,rows:rows.length,
  preflight_review:preflightReview,preflight_excluded:preflightExcluded,preflight_evidence_candidates:preflightEligibleEvidence,
  ...(compactResult?{compact_measurement:compactResult,compact_source_evidence:{source_id:source.id,advertiser_id:advertiser,feed_id:feed,download_sha256:digest,source_controls_rechecked:true,durable_archive_verified:false,production_write_authorized:false,retention_authorized:false}}:{}),
  currency_source:currencySource,source_currency_explicit:currencySource==="feed_column",
  schema_status:profileAwinHeader(csv).status,
  schema_fields:profileAwinHeader(csv).fields,
  schema_delimiter:profileAwinHeader(csv).delimiter,
  sample_headers:header!.filter(x=>/^(merchant_id|merchant_product_id|product_name|search_price|currency|stock_status|aw_deep_link|ean|gtin|mpn|advertiser_id|id|title|price|availability)$/i.test(x)).slice(0,20),
  private_only:true,no_database_writes:true,no_publication:true});
 // Do not open a new write session if provider validation has consumed the budget.
 if(Date.now()>importDeadline)return reply({status:"private_import_budget_exhausted",private_only:true,no_publication:true},503);
 // Recheck after the potentially slow provider download and full-file validation.
 if(!(await privateStagingAllowed(db)))
  return reply({error:"Private import stopped before database writes",private_only:true},423);
 const runFilename=`GENAWIN__${feed}__${filename}`;
 const ownerId=owner[0].user_id;
 const runFields="id,status,created_by,permission_status,total_count,review_count,excluded_count";
 const findPrior=()=>db.from("feed_import_runs").select(runFields).eq("merchant_id",advertiser)
  .eq("filename",runFilename).order("created_at",{ascending:false}).limit(1).maybeSingle();
 let {data:run,error:runError}=await findPrior();
 if(runError)return reply({error:"Could not check existing import"},503);
 if(!run){
  // A stable primary key makes simultaneous starts for the same snapshot converge.
  const hex=createHash("sha256").update(JSON.stringify(["awin-auto-import",advertiser,feed,digest])).digest("hex");
  const id=`${hex.slice(0,8)}-${hex.slice(8,12)}-8${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`;
  const {error:insertError}=await db.from("feed_import_runs").upsert({
   id,created_by:ownerId,merchant_id:advertiser,merchant_name:name,
   filename:runFilename,status:"importing",permission_status:"unverified",
   total_count:0,review_count:0,excluded_count:0
  },{onConflict:"id",ignoreDuplicates:true});
  if(insertError)return reply({error:"Could not create private auto-import"},503);
  ({data:run,error:runError}=await findPrior());
  if(runError||!run)return reply({error:"Could not load private auto-import"},503);
 }
 if(run.created_by!==ownerId)return reply({error:"Prior import owner mismatch"},409);
 const runId=run.id;
 const loadSession=()=>db.from("large_feed_import_sessions")
  .select("next_sequence,committed_count,source_digest,completed_at").eq("import_id",runId).maybeSingle();
 let {data:session,error:sessionError}=await loadSession();
 if(sessionError)return reply({error:"Could not check private import session"},503);
 if(!session){
  // Recover an interrupted start only for an untouched, still-private run.
  if(run.status!=="importing"||run.permission_status!=="unverified"||
     run.total_count!==0||run.review_count!==0||run.excluded_count!==0)
   return reply({error:"Missing session on non-empty or closed import"},409);
  const {data:records,error:recordsError}=await db.from("feed_import_records")
   .select("id").eq("import_id",runId).limit(1);
  if(recordsError)return reply({error:"Could not check existing private records"},503);
  if(!records||records.length>0)return reply({error:"Existing records require a matching session"},409);
  const {error:setupError}=await db.from("large_feed_import_sessions")
   .upsert({import_id:runId,source_digest:digest},{onConflict:"import_id",ignoreDuplicates:true});
  if(setupError)return reply({error:"Private import session setup failed"},503);
  ({data:session,error:sessionError}=await loadSession());
  if(sessionError||!session)return reply({error:"Could not load private import session"},503);
 }
 if(session.source_digest!==digest)return reply({error:"Resume fingerprint mismatch"},409);
 if(session.completed_at&&session.committed_count===rows.length){
  try{
   const verifiedSkus=await attestUnchangedLiveRows(db,runId,advertiser,feed,header!,rows,digest,ownerApprovedImages,ownerApprovedDescriptions,currencySource,importDeadline);
   const canonical=verifiedSkus.length>0?await stageLiveAwinCanonicalCandidates(db,{
    importId:runId,advertiser,feed,digest,limit:verifiedSkus.length,merchantProductIds:verifiedSkus
   }):{status:"no_fresh_exact_feed_rows",eligible:0,canonicalAccepted:0,canonicalRejected:0};
   return reply({status:"already_staged",advertiser_id:advertiser,feed_id:feed,
    records:rows.length,live_verified_rows:verifiedSkus.length,canonical,private_only:true,no_publication:true});
  }catch{return reply({error:"Exact live feed recheck could not be recorded",private_only:true},503);}
 }
 if(session.completed_at||run.status!=="importing"||run.permission_status!=="unverified")
  return reply({error:"Private import is not writable"},409);
 let committed=session.committed_count;
 for(let i=session.next_sequence;i<Math.ceil(rows.length/250);i++){
  if(Date.now()>importDeadline)return reply({status:"private_import_resumable",saved_records:committed,run_id:runId,private_only:true,no_publication:true},202);
  // An owner stop can be applied while a larger import is processing. Leave
  // an interrupted session resumable rather than finishing after a stop.
  if(!(await privateStagingAllowed(db)))
   return reply({error:"Private import paused by global controls",saved_records:committed,run_id:runId,private_only:true},423);
  const batch=rows.slice(i*250,(i+1)*250);
  const records=prepareGeneralBatch(advertiser,feed,header!,batch);
  // Explicit machine provenance, with human publication rights STILL unverified.
  const staged=records.map(record=>({...record,metadata:{...record.metadata,
   ...privateImportProvenance(currencySource,record.currency)}}));
  const chunkDigest=createHash("sha256").update(JSON.stringify({headers:header,rows:batch,feedId:feed})).digest("hex");
  const {data:done,error}=await db.rpc("append_general_awin_feed_chunk",{
   p_import_id:runId,p_sequence:i,p_digest:chunkDigest,p_rows:staged
  });
  if(error){
   const {data:latest}=await loadSession();
   if(latest?.completed_at&&latest.source_digest===digest&&latest.committed_count===rows.length){
    try{
     const verifiedSkus=await attestUnchangedLiveRows(db,runId,advertiser,feed,header!,rows,digest,ownerApprovedImages,ownerApprovedDescriptions,currencySource,importDeadline);
     const canonical=verifiedSkus.length>0?await stageLiveAwinCanonicalCandidates(db,{
      importId:runId,advertiser,feed,digest,limit:verifiedSkus.length,merchantProductIds:verifiedSkus
     }):{status:"no_fresh_exact_feed_rows",eligible:0,canonicalAccepted:0,canonicalRejected:0};
     return reply({status:"already_staged",advertiser_id:advertiser,feed_id:feed,
      records:rows.length,live_verified_rows:verifiedSkus.length,canonical,private_only:true,no_publication:true});
    }catch{return reply({error:"Exact live feed retry evidence unavailable",private_only:true},503);}
   }
   return reply({error:"Private batch rejected",saved_records:committed,run_id:runId,private_only:true},503);
  }
  committed=Number(done?.committed??0);
 }
 if(Date.now()>importDeadline)return reply({status:"private_import_resumable",saved_records:committed,run_id:runId,private_only:true,no_publication:true},202);
 if(!(await privateStagingAllowed(db)))
  return reply({error:"Private import stopped before completion",saved_records:committed,run_id:runId,private_only:true},423);
 const {data:finish,error:finishError}=await db.rpc("finish_general_awin_feed_import",{p_import_id:runId,p_total:rows.length});
 if(finishError)return reply({error:"Private import finish failed",run_id:runId},503);
 // The authenticated, exact same feed digest is rechecked after commit.
 // Only rechecked rows may enter the EXISTING scoring pipeline as draft/held.
 let verifiedSkus:string[]=[];
  let canonical:{status:string;eligible:number;canonicalAccepted:number;canonicalRejected:number}={
  status:"no_fresh_exact_feed_rows",eligible:0,canonicalAccepted:0,canonicalRejected:0
 };
 try{
  verifiedSkus=await attestUnchangedLiveRows(db,runId,advertiser,feed,header!,rows,digest,ownerApprovedImages,ownerApprovedDescriptions,currencySource,importDeadline);
  if(verifiedSkus.length>0)canonical=await stageLiveAwinCanonicalCandidates(db,{
   importId:runId,advertiser,feed,digest,limit:verifiedSkus.length,merchantProductIds:verifiedSkus
  });
 }catch{canonical={status:"canonical_private_staging_unavailable",eligible:0,
  canonicalAccepted:0,canonicalRejected:0};}
 return reply({status:"private_review",advertiser_id:advertiser,feed_id:feed,
  run_id:runId,records:rows.length,review:finish?.review,excluded:finish?.excluded,
  live_verified_rows:verifiedSkus.length,canonical,private_only:true,no_publication:true,
  source_remains_paused:true});
}
 
/** Vercel Cron invokes GET; the selected allowlisted feed rotates by UTC day. */
export async function GET(request:NextRequest){return POST(request);}
