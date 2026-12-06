import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import {csvRowsFromChunks} from "../feed-imports/stream-csv.ts";
import {
 PNEUS_ADVERTISER_ID,PNEUS_FEED_ID,PNEUS_MAX_DOWNLOADED,PNEUS_MAX_EXPANDED,
 PNEUS_MAX_ROWS,PNEUS_BATCH_SIZE,pneusPrivateHeader,validatePneusIdentity,
 preparePneusPrivateBatch,preparePneusUkGbpBatch
} from "./pneus-online-private.ts";

// Offline, private-only shadow replay. No DB client, network, archive deletion,
// or admission route. Caller must separately establish current source rights.
const VERSION="pneus-shadow-v1";
const SCOPE="awin:15236:26513";
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
function canonical(value){
 if(value===null||typeof value==="string"||typeof value==="boolean")return JSON.stringify(value);
 if(typeof value==="number"&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
 if(value&&Object.getPrototypeOf(value)===Object.prototype)
  return "{"+Object.keys(value).sort().map(key=>JSON.stringify(key)+":"+canonical(value[key])).join(",")+"}";
 throw Error("unsupported_shadow_value");
}
const fingerprint=(kind,value)=>digest(VERSION+"\n"+kind+"\n"+canonical(value));
const terms=new Set(["rrp_price","store_price","sale_price","sale_price_effective_date",
 "saving","savings_percent","delivery_cost","delivery_time","shipping",
 "unit_pricing_measure","unit_pricing_base_measure","stock_quantity","valid_from","valid_to"]);
function splitRow(row){
 const {merchant_id,merchant_product_id,price,currency,status,reasons,metadata,...details}=row;
 if(merchant_id!==PNEUS_ADVERTISER_ID||metadata.feed_id!==PNEUS_FEED_ID||
  metadata.release_approved!==false||metadata.tyre_fitment_verified!==false||
  metadata.source_image_rights_confirmed!==false||metadata.source_description_rights_confirmed!==false||
  (metadata.source_currency_explicit!==true&&!(metadata.tyre_adapter==="pneus_online_private_gbp_v2"&&((metadata.currency_source==="pneus_uk_programme_gbp_private_only"&&currency==="GBP")||(metadata.currency_source==="feed_column"&&currency!=="GBP"&&status==="excluded")))&&(status!=="excluded"||currency!=="")))
  throw Error("shadow_private_gate_failed");
 const {availability,availability_source,source_updated_at,source_catalogue_fields,
  source_currency_explicit,price_observation_kind,...contentMetadata}=metadata;
 const contentFields={},termFields={};
 for(const [key,value] of Object.entries(source_catalogue_fields)){
  (terms.has(key)?termFields:contentFields)[key]=value;
 }
 return {sku:merchant_product_id,sourceUpdatedAt:source_updated_at,
  content:{...details,metadata:{...contentMetadata,source_catalogue_fields:contentFields}},
  observation:{price,currency,status,reasons,availability,availability_source,
   source_currency_explicit,price_observation_kind,termFields}};
}
function addPayload(pool,kind,payload){
 const hash=fingerprint(kind,payload);
 if(!pool.has(hash))pool.set(hash,payload);
 else if(canonical(pool.get(hash))!==canonical(payload))throw Error("shadow_hash_collision");
 return hash;
}
function assertManifest(snapshot){
 if(snapshot?.version!==VERSION||snapshot.scope!==SCOPE||snapshot.privateOnly!==true||
  snapshot.noPublication!==true||!["legacy","gbp_v2"].includes(snapshot.normalizationVersion??"legacy")||!/^([a-f0-9]{64})$/.test(snapshot.sha256)||
  !Number.isFinite(Date.parse(snapshot.observedAt))||
  !(snapshot.members instanceof Map)||snapshot.members.size!==snapshot.expectedRows||
  snapshot.expectedRows<1||snapshot.expectedRows>PNEUS_MAX_ROWS||
  !(snapshot.contents instanceof Map)||!(snapshot.observations instanceof Map))
  throw Error("invalid_shadow_manifest");
}

/** The expected digest is SHA-256 of the decompressed bytes, exactly as the
 * existing Pneus worker records it. A complete validated count is mandatory.
 * This is a bounded in-memory pilot, not a durable transaction or lease.
 */
export async function replayPneusSnapshot({compressed,sha256,expectedRows,observedAt,normalizationVersion="legacy"}){
 if(!(compressed instanceof Uint8Array)||compressed.length<2||compressed.length>PNEUS_MAX_DOWNLOADED||
  compressed[0]!==0x1f||compressed[1]!==0x8b||typeof sha256!=="string"||!/^[a-f0-9]{64}$/.test(sha256)||
  !Number.isSafeInteger(expectedRows)||expectedRows<1||expectedRows>PNEUS_MAX_ROWS||
  typeof observedAt!=="string"||!Number.isFinite(Date.parse(observedAt)))
  throw Error("invalid_shadow_input");
 if(normalizationVersion!=="legacy"&&normalizationVersion!=="gbp_v2")throw Error("invalid_shadow_normalization_version");
 const normalize=normalizationVersion==="gbp_v2"?preparePneusUkGbpBatch:preparePneusPrivateBatch;
 const plain=gunzipSync(compressed,{maxOutputLength:PNEUS_MAX_EXPANDED});
 if(digest(plain)!==sha256)throw Error("shadow_digest_mismatch");
 const text=new TextDecoder("utf-8",{fatal:true}).decode(plain);
 const delimiter=text.slice(0,15000).split("\n",1)[0].includes("\t")?"\t":",";
 const seen=new Set(),members=new Map(),contents=new Map(),observations=new Map();
 let header=null,batch=[];
 let excluded=0;
 function flush(){
  if(!batch.length)return;
  const mapped=normalize(PNEUS_ADVERTISER_ID,PNEUS_FEED_ID,header,batch);
  for(const row of mapped){
   const {sku,sourceUpdatedAt,content,observation}=splitRow(row);
   if(members.has(sku))throw Error("shadow_duplicate_normalized_sku");
   const contentHash=addPayload(contents,"content",content);
   const observationHash=addPayload(observations,"observation",observation);
   members.set(sku,{contentHash,observationHash,sourceUpdatedAt});
   if(observation.status==="excluded")excluded++;
  }
  batch=[];
 }
 for await(const cells of csvRowsFromChunks((async function*(){yield text;})(),delimiter,120,10000)){
  if(!header){header=cells.map(x=>x.trim());pneusPrivateHeader(header);continue;}
  validatePneusIdentity(header,cells,seen);
  if(seen.size>expectedRows)throw Error("shadow_count_mismatch");
  batch.push(cells);
  if(batch.length===PNEUS_BATCH_SIZE)flush();
 }
 flush();
 if(!header||seen.size!==expectedRows||members.size!==expectedRows)throw Error("shadow_count_mismatch");
 const snapshot={version:VERSION,scope:SCOPE,privateOnly:true,noPublication:true,
  sha256,normalizationVersion,expectedRows,observedAt:new Date(observedAt).toISOString(),excluded,members,contents,observations};
 assertManifest(snapshot);
 return snapshot;
}

/** Reconstruct the exact normalized private row (not the original CSV bytes).
 * Original bytes remain in the immutable archive. Verify both payload hashes.
 */
export function restorePneusRow(snapshot,sku){
 assertManifest(snapshot);
 const member=snapshot.members.get(sku);
 if(!member)throw Error("shadow_sku_missing");
 const c=snapshot.contents.get(member.contentHash),o=snapshot.observations.get(member.observationHash);
 if(!c||!o||fingerprint("content",c)!==member.contentHash||
  fingerprint("observation",o)!==member.observationHash)throw Error("shadow_payload_mismatch");
 const {metadata,...details}=c;
 const {source_catalogue_fields,...otherMetadata}=metadata;
 const {price,currency,status,reasons,termFields,...evidence}=o;
 return structuredClone({merchant_id:PNEUS_ADVERTISER_ID,merchant_product_id:sku,...details,
  price,currency,status,reasons,metadata:{...otherMetadata,...evidence,
   source_updated_at:member.sourceUpdatedAt,source_catalogue_fields:{...source_catalogue_fields,...termFields}}});
}

/** Compare only two complete manifests of the same source. A missing SKU is
 * absence from this feed, not an asserted public stock withdrawal.
 */
export function comparePneusSnapshots(previous,current){
 assertManifest(previous);assertManifest(current);
 if((previous.normalizationVersion??"legacy")!==(current.normalizationVersion??"legacy"))throw Error("shadow_cross_version_comparison");
 if(Date.parse(current.observedAt)<=Date.parse(previous.observedAt))throw Error("shadow_snapshot_order");
 const result={added:0,absent:0,unchanged:0,contentChanged:0,observationChanged:0,
  bothChanged:0,sourceTimestampOnly:0,privateOnly:true,noPublication:true};
 for(const [sku,member] of current.members){
  const prior=previous.members.get(sku);
  if(!prior){result.added++;continue;}
  const content=prior.contentHash!==member.contentHash;
  const observation=prior.observationHash!==member.observationHash;
  if(content&&observation)result.bothChanged++;
  else if(content)result.contentChanged++;
  else if(observation)result.observationChanged++;
  else if(prior.sourceUpdatedAt!==member.sourceUpdatedAt)result.sourceTimestampOnly++;
  else result.unchanged++;
 }
 for(const sku of previous.members.keys())if(!current.members.has(sku))result.absent++;
 return result;
}


/** Compare the exact normalized insert contract, including metadata and rights.
 * PostgreSQL numeric transport may return number instead of decimal string.
 * No other differences are discarded; historical adapter drift must fail parity.
 */
export function compareLegacyPneusRow(replayed,legacy){
 const price=value=>{
  if(value===null)return null;
  if(typeof value!=="number"&&typeof value!=="string")throw Error("invalid_legacy_price");
  const raw=String(value);
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw))throw Error("invalid_legacy_price");
  return Number(raw).toFixed(2);
 };
 const fields=["merchant_id","merchant_product_id","awin_product_id","title","price","currency",
  "brand","category","status","reasons","image_url","metadata"];
 try{
  const project=row=>Object.fromEntries(fields.map(key=>[key,key==="price"?price(row[key]):row[key]]));
  return canonical(project(replayed))===canonical(project(legacy));
 }catch{return false;}
}

/** Build a serializable, deduplicated shadow ledger from two complete replays.
 * This is an offline persistence format rehearsal, not production storage.
 * Both snapshot memberships and source timestamps remain independently recoverable.
 */
export function buildPneusShadowLedger(previous,current){
 const delta=comparePneusSnapshots(previous,current);
 if(previous.sha256===current.sha256)throw Error("shadow_duplicate_snapshot_digest");
 const contents=new Map(),observations=new Map(),snapshots=[];
 let originalContentReferences=0,originalObservationReferences=0;
 for(const s of [previous,current]){
  const members=[];
  for(const [sku,member] of s.members){
   // Check both normalized payload hashes and references before pooling.
   restorePneusRow(s,sku);
   const content=s.contents.get(member.contentHash),observation=s.observations.get(member.observationHash);
   if(addPayload(contents,"content",content)!==member.contentHash||
      addPayload(observations,"observation",observation)!==member.observationHash)
    throw Error("shadow_payload_mismatch");
   members.push([sku,structuredClone(member)]);
  }
  originalContentReferences+=s.contents.size;
  originalObservationReferences+=s.observations.size;
  snapshots.push({version:s.version,scope:s.scope,privateOnly:true,noPublication:true,
   sha256:s.sha256,normalizationVersion:s.normalizationVersion??"legacy",observedAt:s.observedAt,expectedRows:s.expectedRows,excluded:s.excluded,members});
 }
 return structuredClone({version:VERSION,scope:SCOPE,privateOnly:true,noPublication:true,
  retentionAuthorized:false,snapshots,contents:Array.from(contents),observations:Array.from(observations),
  delta,metrics:{originalContentReferences,originalObservationReferences,
   pooledContentPayloads:contents.size,pooledObservationPayloads:observations.size}});
}

/** Rehydrate a snapshot from the rehearsal format. Refuse duplicate keys,
 * incomplete membership, corrupt hashes and out-of-scope manifests.
 */
export function restorePneusLedgerSnapshot(ledger,sha256){
 if(ledger?.version!==VERSION||ledger.scope!==SCOPE||ledger.privateOnly!==true||
  ledger.noPublication!==true||ledger.retentionAuthorized!==false||
  !Array.isArray(ledger.snapshots)||ledger.snapshots.length!==2||
  new Set(ledger.snapshots.map(s=>s.sha256)).size!==2)
  throw Error("invalid_shadow_ledger");
 const selected=ledger.snapshots.find(s=>s.sha256===sha256);
 if(!selected)throw Error("shadow_snapshot_missing");
 function uniqueMap(entries,limit){
  if(!Array.isArray(entries)||entries.length>limit||
   entries.some(e=>!Array.isArray(e)||e.length!==2||typeof e[0]!=="string"))
   throw Error("invalid_shadow_ledger_entries");
  const map=new Map(entries);
  if(map.size!==entries.length)throw Error("duplicate_shadow_ledger_key");
  return map;
 }
 const snapshot={...selected,members:uniqueMap(selected.members,PNEUS_MAX_ROWS),
  contents:uniqueMap(ledger.contents,2*PNEUS_MAX_ROWS),
  observations:uniqueMap(ledger.observations,2*PNEUS_MAX_ROWS)};
 assertManifest(snapshot);
 let excluded=0;
 for(const sku of snapshot.members.keys()){
  const row=restorePneusRow(snapshot,sku);
  if(row.status==="excluded")excluded++;
 }
 if(excluded!==snapshot.excluded)throw Error("shadow_exclusion_count_mismatch");
 return snapshot;
}

/** Canonical DB writer transport. No IO, archive bytes must already have been
 * replayed and checked; callers must independently establish rights and parity.
 * A batch is bounded by rows and encoded JSON bytes, not merely row count.
 */
export function* pneusCanonicalWriterBatches(snapshot){
 assertManifest(snapshot);
 if(snapshot.expectedRows>25000)throw Error("shadow_writer_row_limit");
 let batch=[],bytes=2;
 for(const [sku,member] of snapshot.members){
  restorePneusRow(snapshot,sku);
  if(typeof sku!=="string"||sku.trim()!==sku||sku.length<1||sku.length>250||
    (member.sourceUpdatedAt!==null&&typeof member.sourceUpdatedAt!=="string"))throw Error("shadow_writer_identity_invalid");
  const content_text=canonical(snapshot.contents.get(member.contentHash));
  const observation_text=canonical(snapshot.observations.get(member.observationHash));
  if(Buffer.byteLength(content_text)>262144||Buffer.byteLength(observation_text)>262144)
   throw Error("shadow_writer_payload_limit");
  const row={sku,content_text,observation_text,source_updated_at:member.sourceUpdatedAt};
  const size=Buffer.byteLength(JSON.stringify(row))+1;
  // Conservative cap below the DB's 16 MiB input bound; JSONB adds whitespace.
  if(size>4*1024*1024-2)throw Error("shadow_writer_batch_limit");
  if(batch.length&&(batch.length===250||bytes+size>4*1024*1024)){
   yield batch;batch=[];bytes=2;
  }
  batch.push(row);bytes+=size;
 }
 if(batch.length)yield batch;
}

/** Offline dual-version evidence, not a retailer-time delta or durable writer.
 * Both interpretations reference the same verified physical archive. */
export function buildPneusNormalizationPair(legacy,current){
 assertManifest(legacy);assertManifest(current);
 if((legacy.normalizationVersion??"legacy")!=="legacy"||current.normalizationVersion!=="gbp_v2"||
  legacy.sha256!==current.sha256||legacy.expectedRows!==current.expectedRows)
  throw Error("shadow_normalization_pair_invalid");
 const contents=new Map(),observations=new Map(),snapshots=[];
 for(const s of [legacy,current]){
  const members=[];
  for(const [sku,member] of s.members){
   if(!legacy.members.has(sku)||!current.members.has(sku))throw Error("shadow_normalization_membership_mismatch");
   restorePneusRow(s,sku);
   if(addPayload(contents,"content",s.contents.get(member.contentHash))!==member.contentHash||
    addPayload(observations,"observation",s.observations.get(member.observationHash))!==member.observationHash)
    throw Error("shadow_payload_mismatch");
   members.push([sku,structuredClone(member)]);
  }
  snapshots.push({version:VERSION,scope:SCOPE,privateOnly:true,noPublication:true,
   sha256:s.sha256,normalizationVersion:s.normalizationVersion??"legacy",observedAt:s.observedAt,
   expectedRows:s.expectedRows,excluded:s.excluded,members});
 }
 return structuredClone({version:VERSION,scope:SCOPE,kind:"normalization_pair",sha256:legacy.sha256,
  privateOnly:true,noPublication:true,retentionAuthorized:false,snapshots,
  contents:Array.from(contents),observations:Array.from(observations)});
}
export function restorePneusNormalizationPair(pair,version){
 if(pair?.kind!=="normalization_pair"||pair.version!==VERSION||pair.scope!==SCOPE||
  pair.privateOnly!==true||pair.noPublication!==true||pair.retentionAuthorized!==false||
  !["legacy","gbp_v2"].includes(version)||!Array.isArray(pair.snapshots)||pair.snapshots.length!==2||
  pair.snapshots[0]?.normalizationVersion!=="legacy"||pair.snapshots[1]?.normalizationVersion!=="gbp_v2"||
  pair.snapshots.some(s=>s.sha256!==pair.sha256)||pair.snapshots[0].expectedRows!==pair.snapshots[1].expectedRows)
  throw Error("invalid_shadow_normalization_pair");
 function map(entries,limit){
  if(!Array.isArray(entries)||entries.length>limit||entries.some(e=>!Array.isArray(e)||e.length!==2||typeof e[0]!=="string"))
   throw Error("invalid_shadow_ledger_entries");
  const m=new Map(entries);if(m.size!==entries.length)throw Error("duplicate_shadow_ledger_key");return m;
 }
 const contents=map(pair.contents,2*PNEUS_MAX_ROWS),observations=map(pair.observations,2*PNEUS_MAX_ROWS);
 const snapshots=pair.snapshots.map(s=>({...s,members:map(s.members,PNEUS_MAX_ROWS),contents,observations}));
 for(const s of snapshots){
  assertManifest(s);let excluded=0;
  for(const sku of s.members.keys()){
   if(!snapshots[0].members.has(sku)||!snapshots[1].members.has(sku))throw Error("shadow_normalization_membership_mismatch");
   if(restorePneusRow(s,sku).status==="excluded")excluded++;
  }
  if(excluded!==s.excluded)throw Error("shadow_exclusion_count_mismatch");
 }
 return snapshots.find(s=>s.normalizationVersion===version);
}

/** Compact-first single-snapshot transport, independent of legacy SQL rows.
 * The caller must retain and verify the original source archive. This is a
 * serializable private replay artifact, not a database commit or retention grant.
 */
export function buildPneusCompactFirstSnapshot(snapshot){
 assertManifest(snapshot);
 const members=[],contents=new Map(),observations=new Map();
 let excluded=0,logicalFullRowBytes=0;
 for(const [sku,member] of snapshot.members){
  const row=restorePneusRow(snapshot,sku);
  if(row.status==="excluded")excluded++;
  logicalFullRowBytes+=Buffer.byteLength(canonical(row));
  if(addPayload(contents,"content",snapshot.contents.get(member.contentHash))!==member.contentHash||
     addPayload(observations,"observation",snapshot.observations.get(member.observationHash))!==member.observationHash)
   throw Error("shadow_payload_mismatch");
  members.push([sku,structuredClone(member)]);
 }
 if(excluded!==snapshot.excluded)throw Error("shadow_exclusion_count_mismatch");
 const artifact={kind:"compact_first_snapshot",version:VERSION,scope:SCOPE,privateOnly:true,noPublication:true,
  retentionAuthorized:false,sha256:snapshot.sha256,normalizationVersion:snapshot.normalizationVersion??"legacy",
  observedAt:snapshot.observedAt,expectedRows:snapshot.expectedRows,excluded,members,
  contents:Array.from(contents),observations:Array.from(observations)};
 return {artifact,metrics:{logicalFullRowBytes,serializedCompactBytes:Buffer.byteLength(JSON.stringify(artifact)),
  memberCount:members.length,contentCount:contents.size,observationCount:observations.size}};
}

/** Restore without access to a legacy feed_import_records row. */
export function restorePneusCompactFirstSnapshot(artifact){
 if(artifact?.kind!=="compact_first_snapshot"||artifact.retentionAuthorized!==false||
  !["legacy","gbp_v2"].includes(artifact.normalizationVersion))
  throw Error("invalid_compact_first_artifact");
 function unique(entries){
  if(!Array.isArray(entries)||entries.length>PNEUS_MAX_ROWS||
    entries.some(e=>!Array.isArray(e)||e.length!==2||typeof e[0]!=="string"))
   throw Error("invalid_shadow_ledger_entries");
  const map=new Map(entries);
  if(map.size!==entries.length)throw Error("duplicate_shadow_ledger_key");
  return map;
 }
 const snapshot={...artifact,members:unique(artifact.members),contents:unique(artifact.contents),
  observations:unique(artifact.observations)};
 assertManifest(snapshot);
 let excluded=0;const usedContents=new Set(),usedObservations=new Set();
 for(const [sku,member] of snapshot.members){
  if(!sku||sku.trim()!==sku||sku.length>250||!member||
   (member.sourceUpdatedAt!==null&&typeof member.sourceUpdatedAt!=="string"))
   throw Error("shadow_writer_identity_invalid");
  const row=restorePneusRow(snapshot,sku);
  const split=splitRow(row);
  if(fingerprint("content",split.content)!==member.contentHash||
   fingerprint("observation",split.observation)!==member.observationHash)
   throw Error("shadow_payload_mismatch");
  usedContents.add(member.contentHash);usedObservations.add(member.observationHash);
  if(row.status==="excluded")excluded++;
 }
 if(excluded!==snapshot.excluded||usedContents.size!==snapshot.contents.size||
  usedObservations.size!==snapshot.observations.size)throw Error("shadow_compact_manifest_mismatch");
 return snapshot;
}

/** Bounded SQL writer input, generated only after validating the entire artifact.
 * Calls must share one DB transaction: begin, append all batches, seal.
 * Retry the whole transaction after interruption; never expose unsealed rows.
 */
export function* pneusCompactFirstSqlBatches(artifact){
 const snapshot=restorePneusCompactFirstSnapshot(artifact);
 if(snapshot.expectedRows>25000)throw Error("shadow_writer_row_limit");
 let batch=[],bytes=2;
 for(const sku of snapshot.members.keys()){
  const row=restorePneusRow(snapshot,sku);
  const size=Buffer.byteLength(JSON.stringify(row))+1;
  if(size>4*1024*1024-2)throw Error("shadow_writer_batch_limit");
  if(batch.length&&(batch.length===250||bytes+size>4*1024*1024)){
   yield batch;batch=[];bytes=2;
  }
  batch.push(row);bytes+=size;
 }
 if(batch.length)yield batch;
}
