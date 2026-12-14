import {createHash} from "node:crypto";
import {gzipSync,gunzipSync} from "node:zlib";
import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "../../../../lib/supabase/admin";
import {approvedAwinDownloadUrl} from "../../../../lib/awin/approved-feed-url";
import {sourceIngestionFailures,evaluateSourceControls} from "../../../../lib/pipeline/source-readiness";
import {preparePneusPrivateBatch,preparePneusUkGbpBatch,pneusNormalizationVersion,pneusSnapshotDisposition,pneusPrivateHeader} from "../../../../lib/awin/pneus-online-private";
import {csvRowsFromChunks} from "../../../../lib/feed-imports/stream-csv";
import {recordPrivateCronAttempt} from "../../../../lib/awin/private-cron-recorder";
import {PNEUS_ADVERTISER_ID,PNEUS_FEED_ID,PNEUS_PRIVATE_BUCKET,
 PNEUS_MAX_DOWNLOADED,PNEUS_MAX_EXPANDED,PNEUS_MAX_ROWS,PNEUS_BATCH_SIZE,
 pneusPrivateSourceGate,locatePneusFeed,validatePneusIdentity,pneusPrivateObjectKey
} from "../../../../lib/awin/pneus-online-private";

/**
 * Disabled-by-default, private-only Awin feed worker.
 * Uses a snapshot and the existing leased 250-row bulk journal.
 * Never publishes, updates a historical price, activates a source or returns feed rows.
 */
export const maxDuration=300;
const MAX_LIST_BYTES=2_500_000,DEADLINE_MS=42_000,MAX_INVENTORY_ROWS=5000;
const response=(body:unknown,status=200)=>NextResponse.json(body,{status,
 headers:{"Cache-Control":"private,no-store"}});
const sha=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
async function readBounded(res:Response,limit:number){
 if(!res.ok)throw Error("upstream_http");
 if(!res.body)throw Error("upstream_empty");
 const reader=res.body.getReader(),chunks:Uint8Array[]=[];
 let count=0;
 try{
  for(;;){
   const next=await reader.read();if(next.done)break;
   count+=next.value.byteLength;
   if(count>limit)throw Error("upstream_too_large");
   chunks.push(next.value);
  }
 }finally{await reader.cancel().catch(()=>{});}
 const combined=new Uint8Array(count);let offset=0;
 for(const chunk of chunks){combined.set(chunk,offset);offset+=chunk.length;}
 return combined;
}
async function* parse(text:string,delimiter=",",columns=120){
 yield* csvRowsFromChunks((async function*(){yield text;})(),delimiter,columns,10000);
}
async function inventory(key:string,publisher:string){
 const urls=[
  "https://ui.awin.com/productdata-darwin-download/publisher/"+publisher+"/"+encodeURIComponent(key)+"/1/feedList",
  "https://productdata.awin.com/datafeed/list/apikey/"+encodeURIComponent(key)
 ];
 for(const url of urls){
  try{
   const res=await fetch(url,{cache:"no-store",redirect:"error",
    signal:AbortSignal.timeout(12000)});
   const bytes=await readBounded(res,MAX_LIST_BYTES);
   const content=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
   const parsed:string[][]=[];
   for await(const row of parse(content)){
    parsed.push(row);
    if(parsed.length>MAX_INVENTORY_ROWS+1)throw Error("inventory_limit");
   }
   const header=parsed.shift()?.map(v=>v.trim())??[];
   const rawUrl=locatePneusFeed(header,parsed);
   return approvedAwinDownloadUrl(rawUrl,key,PNEUS_FEED_ID);
  }catch{/* only fixed, approved Awin endpoints; fail closed after both */ }
 }
 throw Error("active_feed_not_verified");
}
function expand(bytes:Uint8Array){
 if(bytes.length<2||bytes.length>PNEUS_MAX_DOWNLOADED)throw Error("feed_size_limit");
 const compressed=bytes[0]===0x1f&&bytes[1]===0x8b;
 const plain=compressed?gunzipSync(bytes,{maxOutputLength:PNEUS_MAX_EXPANDED}):bytes;
 if(plain.length>PNEUS_MAX_EXPANDED)throw Error("feed_expanded_limit");
 return {plain,compressed:compressed?bytes:gzipSync(plain),digest:sha(plain)};
}
function csvText(bytes:Uint8Array){
 return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
}
function delimiterOf(text:string){
 const line=text.slice(0,15000).split("\n",1)[0]??"";
 return line.includes("\t")?"\t":",";
}
async function inspect(text:string){
 const delimiter=delimiterOf(text),seen=new Set<string>();
 let header:string[]|null=null,count=0,review=0,excluded=0,explicitGbpRows=0,inferredGbpRows=0,sourceCurrencyExplicit=true;
 let batch:string[][]=[];
 async function validate(){
  if(!header||!batch.length)return;
  const mapped=preparePneusUkGbpBatch(PNEUS_ADVERTISER_ID,PNEUS_FEED_ID,header,batch);
  review+=mapped.filter(x=>x.status==="review").length;
  excluded+=mapped.length-mapped.filter(x=>x.status==="review").length;
  explicitGbpRows+=mapped.filter(x=>x.status==="review"&&x.metadata.source_currency_explicit===true&&x.currency==="GBP").length;
  inferredGbpRows+=mapped.filter(x=>x.status==="review"&&x.metadata.source_currency_explicit===false&&x.currency==="GBP").length;
  batch=[];
 }
 for await(const cells of parse(text,delimiter)){
  if(!header){
   header=cells.map(x=>x.trim());
   sourceCurrencyExplicit=pneusPrivateHeader(header).sourceCurrencyExplicit;
   continue;
  }
  validatePneusIdentity(header,cells,seen);
  batch.push(cells);count++;
  if(count>PNEUS_MAX_ROWS)throw Error("feed_row_limit");
  if(batch.length===PNEUS_BATCH_SIZE)await validate();
 }
 await validate();
 if(!header||count<1||review<1)throw Error("no_eligible_private_rows");
 return {count,review,excluded,sourceCurrencyExplicit,explicitGbpRows,inferredGbpRows};
}
type Job={id:string;state:string;private_import_id:string;validated_total:number;
 snapshot_sha256:string;snapshot_object_key:string;next_sequence:number;committed_rows:number;
 lease_expires_at:string|null;normalization_version:"legacy"|"gbp_v2"};
type Admin=ReturnType<typeof createAdminClient>;
async function readySource(db:Admin){
 const [{data:source,error:sourceError},{data:programme,error:programmeError},
  {data:controls,error:controlError}]=await Promise.all([
  db.from("sources").select("metadata,status,sync_enabled,credential_status,connector_key,source_type")
   .eq("connector_key","awin").maybeSingle(),
  db.from("affiliate_programs").select("metadata,status").eq("provider","awin")
   .eq("region","GB").eq("external_account_id",PNEUS_ADVERTISER_ID).maybeSingle(),
  db.from("system_controls").select("control_key,enabled")
   .in("control_key",["source_ingestion","global_emergency_stop"])
 ]);
 if(sourceError||programmeError||controlError)throw Error("source_registry_error");
 const gates=evaluateSourceControls(controls??[],false);
 if(!gates.ingestion||gates.emergencyStop)return "source_not_paused";
 const p=programme?.metadata&&typeof programme.metadata==="object"&&!Array.isArray(programme.metadata)
  ?programme.metadata as Record<string,unknown>:{};
 const accepted=p.owner_joined_accepted_attestation;
 const programmeApproved=p.publication_approved===true&&accepted&&
  typeof accepted==="object"&&!Array.isArray(accepted)&&
  (accepted as Record<string,unknown>).membership_status==="accepted";
 const m=source?.metadata&&typeof source.metadata==="object"&&!Array.isArray(source.metadata)
  ?source.metadata as Record<string,unknown>:{};
 const active=programmeApproved&&m.owner_attested_release_enabled===true&&
  source?.status==="active"&&source?.sync_enabled===true&&
  sourceIngestionFailures(source,{
   advertiserId:PNEUS_ADVERTISER_ID,
   connectorConfigured:Boolean(process.env.AWIN_DATAFEED_API_KEY&&process.env.AWIN_PUBLISHER_ID)
  }).length===0;
 return pneusPrivateSourceGate(source,undefined,Boolean(active));
}
async function stageSnapshot(db:Admin,key:string,publisher:string){
 // Source rights are checked immediately before any remote product download.
 if(await readySource(db)!=="ready")throw Error("permission_not_ready");
 const downloadUrl=await inventory(key,publisher);
 const upstream=await fetch(downloadUrl,{cache:"no-store",redirect:"error",
  signal:AbortSignal.timeout(25000)});
 const downloaded=await readBounded(upstream,PNEUS_MAX_DOWNLOADED);
 const {plain,compressed,digest}=expand(downloaded);
 const text=csvText(plain);
 const stats=await inspect(text);

 const {data:prior,error:priorError}=await db.from("awin_bulk_import_jobs")
  .select("id,state,private_import_id,normalization_version,snapshot_object_key,validated_total").eq("advertiser_id",PNEUS_ADVERTISER_ID)
  .eq("feed_id",PNEUS_FEED_ID).eq("snapshot_sha256",digest);
 if(priorError)throw Error("job_lookup_failed");
 const versions: {id:string;state:string;version:"legacy"|"gbp_v2"}[]=[];
 for(const job of prior??[]){
  const [{data:run,error:runError},{data:session,error:sessionError}]=await Promise.all([
   db.from("feed_import_runs").select("filename,merchant_id").eq("id",job.private_import_id).maybeSingle(),
   db.from("large_feed_import_sessions").select("source_digest").eq("import_id",job.private_import_id).maybeSingle()
  ]);
  if(runError||sessionError||!run||!session||run.merchant_id!==PNEUS_ADVERTISER_ID||
   session.source_digest!==digest||job.snapshot_object_key!==pneusPrivateObjectKey(digest)||job.validated_total!==stats.count)
   throw Error("pneus_normalization_binding_invalid");
  const version=pneusNormalizationVersion(run.filename,digest);
  if(version!==job.normalization_version)throw Error("pneus_normalization_binding_invalid");
  versions.push({id:job.id,state:job.state,version});
 }
 const disposition=pneusSnapshotDisposition(versions);
 if(disposition.action==="reuse")return {status:disposition.state==="completed"?"already_staged":"existing_snapshot",
  normalization_version:"gbp_v2",job_id:disposition.jobId,records:stats.count,review:stats.review,excluded:stats.excluded,source_currency_explicit:stats.sourceCurrencyExplicit,explicit_gbp_rows:stats.explicitGbpRows,inferred_gbp_rows:stats.inferredGbpRows,private_only:true,no_publication:true};

 const path=pneusPrivateObjectKey(digest);
 const {error:storageError}=await db.storage.from(PNEUS_PRIVATE_BUCKET)
  .upload(path,Buffer.from(compressed),{upsert:false,contentType:"application/gzip"});
 if(storageError){
  if(String(storageError.statusCode)!=="409")throw Error("private_snapshot_store_failed");
  const {data:existing,error}=await db.storage.from(PNEUS_PRIVATE_BUCKET).download(path);
  if(error||!existing)throw Error("private_snapshot_collision_unavailable");
  const existingBytes=new Uint8Array(await existing.arrayBuffer());
  if(expand(existingBytes).digest!==digest)throw Error("private_snapshot_collision_mismatch");
 }

 if(await readySource(db)!=="ready")throw Error("permission_changed_before_import");
 const {data:owners,error:ownerError}=await db.from("user_roles")
  .select("user_id").eq("role","owner").limit(2);
 if(ownerError||!owners||owners.length!==1)throw Error("owner_attribution_unavailable");

 const {data:job,error:jobError}=await db.rpc("stage_pneus_gbp_snapshot",
  {p_digest:digest,p_rows:stats.count,p_owner:owners[0].user_id});
 if(jobError||!job||typeof job.id!=="string")throw Error("private_bulk_job_creation_failed");
 return {status:job.reused?(job.state==="completed"?"already_staged":"existing_snapshot"):"snapshot_ready",
  job_id:job.id,normalization_version:"gbp_v2",reprocessing:disposition.reprocessing,records:stats.count,
  review:stats.review,excluded:stats.excluded,source_currency_explicit:stats.sourceCurrencyExplicit,explicit_gbp_rows:stats.explicitGbpRows,inferred_gbp_rows:stats.inferredGbpRows,no_publication:true};
}
async function processSnapshot(db:Admin,job:Job,started:number){
 const {data:run,error:runError}=await db.from("feed_import_runs").select("filename,merchant_id").eq("id",job.private_import_id).maybeSingle();
 if(runError||!run||run.merchant_id!==PNEUS_ADVERTISER_ID)throw Error("pneus_normalization_binding_invalid");
 const version=pneusNormalizationVersion(run.filename,job.snapshot_sha256);
 if(version!==job.normalization_version||job.snapshot_object_key!==pneusPrivateObjectKey(job.snapshot_sha256))throw Error("pneus_normalization_binding_invalid");
 const normalize=version==="gbp_v2"?preparePneusUkGbpBatch:preparePneusPrivateBatch;
 const {data:lease,error:claimError}=await db.rpc("claim_private_awin_bulk_job",
  {p_job_id:job.id,p_lease_seconds:110});
 if(claimError)throw Error("private_bulk_claim_rejected");
 if(!lease)return {status:"already_claimed_or_not_ready",job_id:job.id,private_only:true,no_publication:true};
 if(lease.terminal_reconciled===true)return {status:"completed",job_id:job.id,committed:Number(lease.committed_rows),total:job.validated_total,terminal_reconciled:true,private_only:true,no_publication:true};
 const token=String(lease.lease_token??"");
 let progress=Number(lease.committed_rows??0);
 let released=false;
 try{
  const {data:blob,error:storageError}=await db.storage.from(PNEUS_PRIVATE_BUCKET)
   .download(job.snapshot_object_key);
  if(storageError||!blob)throw Error("snapshot_unavailable");
  if(blob.size>PNEUS_MAX_DOWNLOADED)throw Error("snapshot_size_limit");
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const {plain,digest}=expand(bytes);
  if(digest!==job.snapshot_sha256)throw Error("snapshot_digest_mismatch");
  const text=csvText(plain),delimiter=delimiterOf(text);
  let header:string[]|null=null,batch:string[][]=[],scanned=0;
  let sequence=Number(lease.next_sequence??0);
  const skip=progress;
  if(!Number.isSafeInteger(skip)||skip<0||skip>job.validated_total||sequence!==Math.ceil(skip/PNEUS_BATCH_SIZE))throw Error("snapshot_checkpoint_not_complete");
  async function flush(){
   if(!header||!batch.length)return;
   if(await readySource(db)!=="ready")throw Error("permission_revoked");
   const mapped=normalize(PNEUS_ADVERTISER_ID,PNEUS_FEED_ID,header,batch);
   const batchDigest=createHash("sha256").update(JSON.stringify({
    headers:header,rows:batch,feedId:PNEUS_FEED_ID})).digest("hex");
   const {data,error}=await db.rpc("append_general_awin_feed_chunk",{
    p_import_id:job.private_import_id,p_sequence:sequence,p_digest:batchDigest,p_rows:mapped
   });
   if(error)throw Error("append_private_batch_failed");
   progress=Number(data?.committed??progress);
   sequence=Number(data?.next_sequence??sequence+1);
   batch=[];
  }
  for await(const cells of parse(text,delimiter)){
   if(!header){header=cells.map(c=>c.trim());pneusPrivateHeader(header);continue;}
   if(cells.length!==header.length)throw Error("snapshot_invalid_columns");
   scanned++;
   if(scanned<=skip)continue;
   batch.push(cells);
   if(batch.length===PNEUS_BATCH_SIZE){
    await flush();
    if(Date.now()-started>DEADLINE_MS)break;
   }
  }
  if(batch.length)await flush();
  if(scanned===job.validated_total){
   if(progress!==job.validated_total)throw Error("snapshot_checkpoint_not_complete");
   const {error}=await db.rpc("finish_general_awin_feed_import",{
    p_import_id:job.private_import_id,p_total:job.validated_total});
   if(error)throw Error("private_import_finish_rejected");
  }
  const {data:checkpoint,error:checkpointError}=await db.rpc("reconcile_private_awin_bulk_job",
   {p_job_id:job.id,p_lease_token:token,p_release:true});
  if(checkpointError)throw Error("checkpoint_reconcile_failed");
  released=true;
  return {status:checkpoint?.state,job_id:job.id,committed:progress,
   total:job.validated_total,private_only:true,no_publication:true};
 }finally{
  if(!released){try{
   await db.rpc("reconcile_private_awin_bulk_job",
    {p_job_id:job.id,p_lease_token:token,p_release:true});
  }catch{/* keep failure non-public, next invocation retries lease safely */}}
 }
}
/** Explicitly selected historical archive rehearsal, never a publication or retention decision. */
async function replayCompactArchive(db:Admin,jobId:string,started:number){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(jobId))
  throw Error("compact_replay_binding_invalid");
 const {data:j,error}=await db.from("awin_bulk_import_jobs")
  .select("id,private_import_id,snapshot_sha256,snapshot_object_key,normalization_version,validated_total,committed_rows,created_at")
  .eq("id",jobId).eq("advertiser_id",PNEUS_ADVERTISER_ID).eq("feed_id",PNEUS_FEED_ID).eq("state","completed").maybeSingle();
 if(error||!j||!Number.isSafeInteger(j.validated_total)||j.validated_total<1||j.validated_total>25000||
  j.committed_rows!==j.validated_total||typeof j.snapshot_sha256!=="string"||
  !/^[a-f0-9]{64}$/.test(j.snapshot_sha256)||j.snapshot_object_key!==pneusPrivateObjectKey(j.snapshot_sha256))
  throw Error("compact_replay_binding_invalid");
 const [{data:run,error:runError},{data:session,error:sessionError}]=await Promise.all([
  db.from("feed_import_runs").select("filename,merchant_id,status,permission_status,total_count").eq("id",j.private_import_id).maybeSingle(),
  db.from("large_feed_import_sessions").select("source_digest,completed_at,committed_count").eq("import_id",j.private_import_id).maybeSingle()
 ]);
 if(runError||sessionError||!run||!session||run.merchant_id!==PNEUS_ADVERTISER_ID||
  run.status!=="private_review"||run.permission_status!=="unverified"||run.total_count!==j.validated_total||
  session.source_digest!==j.snapshot_sha256||!session.completed_at||session.committed_count!==j.validated_total||
  pneusNormalizationVersion(run.filename,j.snapshot_sha256)!==j.normalization_version)
  throw Error("compact_replay_binding_invalid");
 if(await readySource(db)!=="ready")throw Error("permission_revoked");
 const {readVerifiedPneusArchive,assessPneusArchiveParity}=await import("../../../../lib/awin/pneus-verified-archive.mjs");
 const authorize=async()=>await readySource(db)==="ready";
 const verified=await readVerifiedPneusArchive(db.storage,j,authorize).catch((error:unknown)=>{
  if(error instanceof Error&&["compact_replay_binding_invalid","permission_revoked","snapshot_bucket_not_private","snapshot_unavailable","snapshot_size_limit","snapshot_digest_mismatch"].includes(error.message))throw error;
  throw Error("compact_replay_archive_read_failed");
 });
 const compressed=verified.compressed;
 // Explicit measurement-only mode: no compact database writer, no new archive,
 // no publication. Existing cron attempt journaling is unchanged.
 if(process.env.PNEUS_COMPACT_REPLAY_MEASUREMENT_ONLY==="true"){
  const checkCount=async()=>{
   const {count,error}=await db.from("feed_import_records").select("id",{count:"exact",head:true}).eq("import_id",j.private_import_id);
   if(error||count===null)throw Error("compact_replay_count_read_failed");
   if(count!==j.validated_total)throw Error("compact_replay_count_mismatch");
  };
  await checkCount();
  const historical=async function*(){
   // Use the existing (import_id, merchant_product_id) index. Exact
   // historical SKU uniqueness is also enforced by the parity assessor;
   // any duplicate skipped at a page boundary fails the expected count.
   let lastSku:string|null=null;
   for(let offset=0;offset<j.validated_total;offset+=250){
    if(Date.now()-started>=230_000)throw Error("compact_replay_budget_exhausted");
    if(!(await authorize()))throw Error("permission_revoked");
    let page=db.from("feed_import_records")
     .select("merchant_id,merchant_product_id,awin_product_id,title,price,currency,brand,category,status,reasons,image_url,metadata")
     .eq("import_id",j.private_import_id).order("merchant_product_id",{ascending:true}).limit(250);
    if(lastSku!==null)page=page.gt("merchant_product_id",lastSku);
    const {data,error}=await page;
    if(error||!data)throw Error("compact_replay_page_read_failed");
    if(data.length!==Math.min(250,j.validated_total-offset))throw Error("compact_replay_page_count_mismatch");
    const nextSku=data[data.length-1]?.merchant_product_id;
    if(typeof nextSku!=="string"||!nextSku||nextSku===lastSku)throw Error("compact_replay_identity_mismatch");
    lastSku=nextSku;
    yield* data;
   }
  };
  const measured=await assessPneusArchiveParity({compressed,sha256:j.snapshot_sha256,expectedRows:j.validated_total,observedAt:j.created_at,normalizationVersion:j.normalization_version},historical(),authorize);
  await checkCount();
  if(!(await authorize()))throw Error("permission_revoked");
  return {status:measured.exactParity?"pneus_compact_measurement_passed":"pneus_compact_measurement_mismatch",...measured,archive_stored_bytes:verified.storedBytes,archive_expanded_bytes:verified.expandedBytes,no_product_row_writes:true,no_product_downloads:true,physical_storage_verified:false};
 }
 const writeWindowEnd=Date.parse(process.env.PNEUS_COMPACT_REPLAY_WINDOW_START_UTC??"")+15*60_000;
 const {resumePneusCompactSnapshot}=await import("../../../../lib/awin/pneus-compact-resume.mjs");
 const {createPneusCompactDbTransport}=await import("../../../../lib/awin/pneus-compact-db-transport.mjs");
 if(await readySource(db)!=="ready")throw Error("permission_revoked");
 const result=await resumePneusCompactSnapshot({
  compressed,sha256:j.snapshot_sha256,expectedRows:j.validated_total,observedAt:j.created_at,
  normalizationVersion:j.normalization_version
 },createPneusCompactDbTransport(db),{maxBatches:12,shouldContinue:async()=>Date.now()<writeWindowEnd&&Date.now()-started<240_000&&await authorize()&&Date.now()<writeWindowEnd&&Date.now()-started<240_000});
 return {status:"pneus_compact_"+result.state,committed:result.committedRows,total:result.total,
  private_only:true,no_publication:true,retention_authorized:false,no_product_downloads:true};
}
/** Explicit compact-first capture pilot; no legacy import creation. */
async function registerFreshCompactCapture(db:Admin,key:string,publisher:string){
 const authorize=async()=>await readySource(db)==="ready";
 if(!(await authorize()))throw Error("permission_not_ready");
 const {data:bucket,error:bucketError}=await db.storage.getBucket(PNEUS_PRIVATE_BUCKET);
 if(bucketError||bucket?.id!==PNEUS_PRIVATE_BUCKET||bucket.public!==false)throw Error("snapshot_bucket_not_private");
 const downloadUrl=await inventory(key,publisher);
 if(!(await authorize()))throw Error("permission_revoked");
 const upstream=await fetch(downloadUrl,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000)});
 const {plain,compressed,digest}=expand(await readBounded(upstream,PNEUS_MAX_DOWNLOADED));
 const stats=await inspect(csvText(plain));
 if(compressed.byteLength>PNEUS_MAX_DOWNLOADED)throw Error("snapshot_size_limit");
 const path=pneusPrivateObjectKey(digest);
 if(!(await authorize()))throw Error("permission_revoked");
 const {error:storageError}=await db.storage.from(PNEUS_PRIVATE_BUCKET)
  .upload(path,Buffer.from(compressed),{upsert:false,contentType:"application/gzip"});
 if(storageError&&String(storageError.statusCode)!=="409")throw Error("private_snapshot_store_failed");
 const {readVerifiedPneusCapture}=await import("../../../../lib/awin/pneus-verified-archive.mjs");
 await readVerifiedPneusCapture(db.storage,{
  snapshot_sha256:digest,snapshot_object_key:path,validated_total:stats.count,
  normalization_version:"gbp_v2",created_at:new Date().toISOString()
 },authorize);
 if(!(await authorize()))throw Error("permission_revoked");
 const {data:manifest,error}=await db.rpc("register_pneus_compact_capture",{p_digest:digest,p_rows:stats.count,p_excluded:stats.excluded});
 if(error||!manifest||manifest.snapshot_sha256!==digest||manifest.snapshot_object_key!==path||
  manifest.validated_total!==stats.count||manifest.normalization_version!=="gbp_v2"||
  !Number.isFinite(Date.parse(manifest.created_at))||typeof manifest.sealed!=="boolean"||typeof manifest.reused!=="boolean")
  throw Error("compact_capture_registration_failed");
 return {status:manifest.sealed?"pneus_compact_capture_already_sealed":"pneus_compact_capture_registered",
  reused:manifest.reused,records:stats.count,review:stats.review,excluded:stats.excluded,
  private_only:true,no_publication:true,retention_authorized:false};
}
/** Resume only a durable compact manifest; never create a legacy job. */
async function resumePendingCompactCapture(db:Admin,started:number){
 const authorize=async()=>await readySource(db)==="ready";
 if(!(await authorize()))throw Error("permission_revoked");
 const {data:manifest,error}=await db.rpc("next_pneus_compact_capture");
 if(error||manifest===undefined)throw Error("compact_capture_discovery_failed");
 if(manifest===null)return null;
 const {readVerifiedPneusCapture}=await import("../../../../lib/awin/pneus-verified-archive.mjs");
 const {resumePneusCompactSnapshot}=await import("../../../../lib/awin/pneus-compact-resume.mjs");
 const {createPneusCompactDbTransport}=await import("../../../../lib/awin/pneus-compact-db-transport.mjs");
 const verified=await readVerifiedPneusCapture(db.storage,manifest,authorize);
 const result=await resumePneusCompactSnapshot({
  compressed:verified.compressed,sha256:manifest.snapshot_sha256,
  expectedRows:manifest.validated_total,observedAt:manifest.created_at,
  normalizationVersion:manifest.normalization_version
 },createPneusCompactDbTransport(db),{maxBatches:12,shouldContinue:async()=>Date.now()-started<240_000&&await authorize()&&Date.now()-started<240_000});
 return {status:"pneus_compact_capture_"+result.state,committed:result.committedRows,total:result.total,
  private_only:true,no_publication:true,no_product_downloads:true,retention_authorized:false};
}
export async function GET(request:NextRequest){
 const secret=process.env.CRON_SECRET;
 if(!secret||secret.length<16||request.headers.get("authorization")!=="Bearer "+secret)
  return response({error:"Unauthorized"},401);
 return recordPrivateCronAttempt("pneus_private_import",runPrivatePneus);
}
async function runPrivatePneus(){
 // Owner accepted the Awin shopping-catalogue programme. Reuse the global
 // automated-feed activation plus the exact advertiser membership/source gate,
 // instead of a missing retired Pneus-only environment flag.
 if(process.env.AWIN_AUTO_IMPORT_ENABLED!=="true")
  return response({status:"disabled",private_only:true,required_setting:"AWIN_AUTO_IMPORT_ENABLED"});
 const started=Date.now();
 let stage="source_gate";
 try{
  const db=createAdminClient();
  const gate=await readySource(db);
  if(gate!=="ready")return response({status:"blocked",reason:gate,
    private_only:true,no_database_writes:true,no_product_downloads:true});
  stage="job_lookup";
  const jobColumns="id,state,private_import_id,validated_total,snapshot_sha256,snapshot_object_key,next_sequence,committed_rows,lease_expires_at";
  const pendingQuery=(columns:string)=>db.from("awin_bulk_import_jobs").select(columns)
   .eq("advertiser_id",PNEUS_ADVERTISER_ID).eq("feed_id",PNEUS_FEED_ID)
   .in("state",["snapshot_ready","running","retryable"])
   .order("created_at",{ascending:true}).limit(1);
  const versioned=await pendingQuery(jobColumns+",normalization_version");
  let pending=versioned.data as unknown as Job[]|null;
  let legacyDrain=false;
  if(versioned.error){
   // Only a missing column on the fixed projection permits drain-only recovery.
   // Never downgrade on permission, network, timeout or unknown errors.
   if(versioned.error.code!=="42703"||!versioned.error.message?.includes("normalization_version")||
    process.env.PNEUS_NEW_SNAPSHOT_CAPTURE_PAUSED!=="true")
    return response({error:"private_job_registry_unavailable"},503);
   const legacy=await pendingQuery(jobColumns);
   if(legacy.error)return response({error:"private_job_registry_unavailable"},503);
   pending=(legacy.data as unknown as Omit<Job,"normalization_version">[]|null ?? []).map(row=>({...row,normalization_version:"legacy"}));
   legacyDrain=true;
  }
  if(pending?.[0]){
   const job=pending[0];
   if(job.state==="running"&&job.lease_expires_at&&new Date(job.lease_expires_at)>new Date())
    return response({status:"already_running",private_only:true});
   stage="resume_snapshot";
   const result=await processSnapshot(db,job,started);
   return response(result);
  }
  // A missing versioned schema may drain existing legacy jobs only.
  if(legacyDrain)return response({status:"pneus_new_capture_paused",private_only:true,no_publication:true,no_product_downloads:true});
  // Compact capture pilot: the legacy capture circuit breaker must remain on.
  // Never fall back to full-row capture, even when the compact queue is empty.
  if(process.env.PNEUS_COMPACT_CAPTURE_RECOVERY_ENABLED==="true"||process.env.PNEUS_COMPACT_CAPTURE_ENABLED==="true"){
   stage="compact_capture_recovery";
   if(process.env.PNEUS_NEW_SNAPSHOT_CAPTURE_PAUSED!=="true"||process.env.PNEUS_COMPACT_REPLAY_ENABLED==="true")
    throw Error("compact_capture_recovery_configuration_invalid");
   const recovered=await resumePendingCompactCapture(db,started);
   if(recovered)return response(recovered);
   if(process.env.PNEUS_COMPACT_CAPTURE_ENABLED!=="true")
    return response({status:"pneus_compact_capture_queue_empty",private_only:true,no_publication:true,no_product_downloads:true});
   stage="compact_capture_registration";
   const key=process.env.AWIN_DATAFEED_API_KEY??"",publisher=process.env.AWIN_PUBLISHER_ID??"";
   if(!/^[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[0-9]{3,15}$/.test(publisher))
    return response({error:"server_feed_credentials_missing"},503);
   return response(await registerFreshCompactCapture(db,key,publisher));
  }
  // Explicit pilot only; complete existing leased imports before replaying an archive.
  // No fallback to full-row capture if the selected compact rehearsal fails.
  if(process.env.PNEUS_COMPACT_REPLAY_ENABLED==="true"){
   stage="compact_replay";
   if(process.env.PNEUS_NEW_SNAPSHOT_CAPTURE_PAUSED!=="true")throw Error("compact_replay_requires_capture_pause");
   // Every historical replay must be explicitly time-bounded. The hourly
   // cron can enter at most one 15-minute window; invalid or expired settings
   // leave the capture pause intact and never fall through to a writer.
   {
    const windowStart=process.env.PNEUS_COMPACT_REPLAY_WINDOW_START_UTC??"";
    const windowMs=Date.parse(windowStart);
    if(!Number.isFinite(windowMs)||new Date(windowMs).toISOString()!==windowStart||
       started<windowMs||started>=windowMs+15*60_000)
     return response({status:"pneus_measurement_window_closed",private_only:true,no_publication:true,no_product_downloads:true,no_product_row_writes:true});
   }
   return response(await replayCompactArchive(db,process.env.PNEUS_COMPACT_REPLAY_JOB_ID??"",started));
  }
  // Independent storage circuit breaker: preserve existing resumable jobs and evidence.
  // Never disable the global source or interrupt a committed chunk sequence.
  if(process.env.PNEUS_NEW_SNAPSHOT_CAPTURE_PAUSED==="true")
   return response({status:"pneus_new_capture_paused",private_only:true,no_publication:true,no_product_downloads:true});
  stage="credentials";
  const key=process.env.AWIN_DATAFEED_API_KEY??"",publisher=process.env.AWIN_PUBLISHER_ID??"";
  if(!/^[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[0-9]{3,15}$/.test(publisher))
   return response({error:"server_feed_credentials_missing"},503);
  stage="capture_snapshot";
  const staged=await stageSnapshot(db,key,publisher);
  return response({...staged,private_only:true,no_publication:true});
 }catch(error){
  // Safe categorical operator diagnostics, no signed URLs, feed rows or secrets.
  const code=error instanceof Error?error.message:"";
  const allowed=new Set([
   "active_feed_not_verified","format_not_supported","feed_row_limit",
   "no_eligible_private_rows","snapshot_unavailable","snapshot_digest_mismatch",
   "append_private_batch_failed","snapshot_format_changed",
   "permission_not_ready","permission_revoked","permission_changed_before_import",
   "private_bulk_job_creation_failed","private_snapshot_store_failed",
   "upstream_http","upstream_empty","upstream_too_large","feed_size_limit",
   "feed_expanded_limit","invalid_inventory_header","missing_or_ambiguous_active_feed",
   "unsupported_feed_format","invalid_product_columns","cross_advertiser_product",
   "invalid_or_duplicate_product_id","source_registry_error",
   "pneus_invalid_column_layout","pneus_required_fields_missing",
   "pneus_unsupported_format","pneus_stock_evidence_missing",
   "pneus_normalization_binding_invalid","pneus_bad_row_shape",
   "private_bulk_claim_rejected","snapshot_checkpoint_not_complete","private_import_finish_rejected","checkpoint_reconcile_failed","job_lookup_failed","private_snapshot_collision_unavailable","private_snapshot_collision_mismatch","owner_attribution_unavailable","snapshot_size_limit","snapshot_invalid_columns",
   "compact_capture_registration_failed","compact_capture_discovery_failed","compact_capture_recovery_configuration_invalid","compact_replay_binding_invalid","snapshot_bucket_not_private","compact_replay_count_mismatch","compact_replay_count_read_failed","compact_replay_page_read_failed","compact_replay_page_count_mismatch","compact_replay_identity_mismatch","compact_replay_budget_exhausted","compact_replay_requires_capture_pause","compact_db_begin_failed","compact_db_checkpoint_failed","compact_db_append_failed","compact_db_seal_failed",
  "invalid_shadow_input","invalid_shadow_normalization_version","shadow_digest_mismatch","shadow_duplicate_normalized_sku","shadow_count_mismatch","shadow_private_gate_failed","unsupported_shadow_value","shadow_hash_collision","invalid_shadow_manifest","shadow_sku_missing","shadow_payload_mismatch","shadow_exclusion_count_mismatch","shadow_compact_manifest_mismatch","compact_replay_archive_read_failed","compact_replay_reconstruct_failed","compact_replay_metrics_failed"
 ]);
  return response({error:"private_pneus_import_unavailable",
   reason:allowed.has(code)?code:"private_import_failed",
   diagnostic_stage:stage,no_publication:true,private_only:true},503);
 }
}
