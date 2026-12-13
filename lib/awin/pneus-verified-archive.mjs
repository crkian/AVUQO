import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import {PNEUS_PRIVATE_BUCKET,PNEUS_MAX_DOWNLOADED,PNEUS_MAX_EXPANDED,pneusPrivateObjectKey} from "./pneus-online-private.ts";
import {replayPneusSnapshot,restorePneusRow,compareLegacyPneusRow,buildPneusCompactFirstSnapshot} from "./pneus-compact-shadow.mjs";
const digest=b=>createHash("sha256").update(b).digest("hex");
/** Read-only, exact existing Pneus archive; caller must provide trusted job evidence.
 * @param {any} storage
 * @param {any} job
 * @param {()=>Promise<boolean>} authorize
 */
export async function readVerifiedPneusArchive(storage,job,authorize){
 if(!job||job.committed_rows!==job.validated_total)throw Error("compact_replay_binding_invalid");
 return readBoundArchive(storage,job,authorize);
}
/** Fresh compact capture readback. Requires a trusted validated capture manifest;
 * no legacy job, publication or write authorization is implied.
 * @param {any} storage
 * @param {any} manifest
 * @param {()=>Promise<boolean>} authorize
 */
export async function readVerifiedPneusCapture(storage,manifest,authorize){
 if(!manifest||manifest.normalization_version!=="gbp_v2"||manifest.committed_rows!==undefined)throw Error("compact_replay_binding_invalid");
 const verified=await readBoundArchive(storage,manifest,authorize);
 await replayPneusSnapshot({compressed:verified.compressed,sha256:manifest.snapshot_sha256,expectedRows:manifest.validated_total,observedAt:manifest.created_at,normalizationVersion:manifest.normalization_version});
 if(await authorize()!==true)throw Error("permission_revoked");
 return verified;
}
/** @param {any} storage
 * @param {any} job
 * @param {()=>Promise<boolean>} authorize
 */
async function readBoundArchive(storage,job,authorize){
 if(!job||typeof job.snapshot_sha256!=="string"||!/^[a-f0-9]{64}$/.test(job.snapshot_sha256)||job.snapshot_object_key!==pneusPrivateObjectKey(job.snapshot_sha256)||!Number.isSafeInteger(job.validated_total)||job.validated_total<1||job.validated_total>25000||!["legacy","gbp_v2"].includes(job.normalization_version)||!Number.isFinite(Date.parse(job.created_at))||typeof authorize!=="function")throw Error("compact_replay_binding_invalid");
 if(await authorize()!==true)throw Error("permission_revoked");
 const {data:bucket,error:bucketError}=await storage.getBucket(PNEUS_PRIVATE_BUCKET);
 if(bucketError||bucket?.id!==PNEUS_PRIVATE_BUCKET||bucket.public!==false)throw Error("snapshot_bucket_not_private");
 const {data:blob,error}=await storage.from(PNEUS_PRIVATE_BUCKET).download(job.snapshot_object_key,{}, {cache:"no-store"});
 if(error||!blob)throw Error("snapshot_unavailable");
 if(!Number.isSafeInteger(blob.size)||blob.size<2||blob.size>PNEUS_MAX_DOWNLOADED)throw Error("snapshot_size_limit");
 const compressed=new Uint8Array(await blob.arrayBuffer());
 if(compressed.length!==blob.size||compressed[0]!==0x1f||compressed[1]!==0x8b)throw Error("snapshot_digest_mismatch");
 let plain;
 try{plain=gunzipSync(compressed,{maxOutputLength:PNEUS_MAX_EXPANDED});}catch{throw Error("snapshot_digest_mismatch");}
 if(digest(plain)!==job.snapshot_sha256)throw Error("snapshot_digest_mismatch");
 if(await authorize()!==true)throw Error("permission_revoked");
 return {compressed,storedDigest:digest(compressed),storedBytes:compressed.byteLength,expandedBytes:plain.byteLength};
}
/** Recompute using the existing versioned supplier normalizer, compare all
 * historical private rows, return aggregates only. No synthetic ingestion IDs.
 * @param {any} input
 * @param {AsyncIterable<any>|Iterable<any>} historical
 * @param {()=>Promise<boolean>} authorize
 */
export async function assessPneusArchiveParity(input,historical,authorize){
 if(await authorize()!==true)throw Error("permission_revoked");
 const snapshot=await replayPneusSnapshot(input).catch(error=>{
  // Expose only fixed internal contract errors; never supplier data or URLs.
  const known=["invalid_shadow_input","invalid_shadow_normalization_version","shadow_digest_mismatch","shadow_duplicate_normalized_sku","shadow_count_mismatch","shadow_private_gate_failed","unsupported_shadow_value","shadow_hash_collision","invalid_shadow_manifest","shadow_payload_mismatch","pneus_invalid_column_layout","pneus_required_fields_missing","pneus_unsupported_format","pneus_stock_evidence_missing","pneus_bad_row_shape","invalid_or_duplicate_product_id","cross_advertiser_product"];
  if(error instanceof Error&&known.includes(error.message))throw error;
  throw Error("compact_replay_reconstruct_failed");
 });
 const seen=new Set();let mismatches=0,scanned=0;
 for await(const row of historical){
  if(++scanned>snapshot.expectedRows)throw Error("compact_replay_count_mismatch");
  const sku=row?.merchant_product_id;
  if(typeof sku!=="string"||seen.has(sku))throw Error("compact_replay_identity_mismatch");
  seen.add(sku);
  if(!snapshot.members.has(sku)||!compareLegacyPneusRow(restorePneusRow(snapshot,sku),row))mismatches++;
 }
 if(scanned!==snapshot.expectedRows)throw Error("compact_replay_count_mismatch");
 if(await authorize()!==true)throw Error("permission_revoked");
 let metrics;
 try{({metrics}=buildPneusCompactFirstSnapshot(snapshot));}
 catch(error){
  if(error instanceof Error&&["shadow_payload_mismatch","shadow_exclusion_count_mismatch","shadow_compact_manifest_mismatch","invalid_shadow_manifest","unsupported_shadow_value"].includes(error.message))throw error;
  throw Error("compact_replay_metrics_failed");
 }
 return Object.freeze({rows:scanned,mismatches,exactParity:mismatches===0,normalizationVersion:snapshot.normalizationVersion,logicalFullRowBytes:metrics.logicalFullRowBytes,serializedCompactBytes:metrics.serializedCompactBytes,private_only:true,no_publication:true,production_write_authorized:false,retention_authorized:false});
}
