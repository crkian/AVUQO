import {canonicalPayload,createCompactPayloadPool} from "./compact-payload.mjs";
import {splitGeneralAwin,restoreGeneralAwin} from "./compact-adapters.mjs";

// Read-only, aggregate-only measurement of the exact normalized private rows.
// This models payload and membership bytes, not PostgreSQL disk consumption.
export function createAwinCompactMeasurement(merchant,feed){
 const pool=createCompactPayloadPool("awin:"+merchant+":"+feed,"general-awin-v1");
 const identities=new Set();
 let rows=0,excluded=0,originalBytes=0,membershipBytes=0;
 return {
  add(row){
   const parts=splitGeneralAwin(row,merchant,feed);
   const original=canonicalPayload(row);
   if(canonicalPayload(restoreGeneralAwin(parts))!==original)throw Error("compact_measurement_parity");
   const identity=canonicalPayload(parts.identity);
   if(identities.has(identity))throw Error("compact_measurement_duplicate");
   identities.add(identity);
   const contentHash=pool.put("content",parts.content),observationHash=pool.put("observation",parts.observation);
   membershipBytes+=Buffer.byteLength(canonicalPayload({identity:parts.identity,receipt:parts.receipt,contentHash,observationHash}));
   originalBytes+=Buffer.byteLength(original);
   rows++;if(row.status==="excluded")excluded++;
  },
  finish(expected){
   if(!Number.isSafeInteger(expected)||expected<1||rows!==expected)throw Error("compact_measurement_count");
   const m=pool.metrics();
   return {rows,excluded,original_payload_bytes:originalBytes,unique_payload_bytes:m.bytes,membership_bytes:membershipBytes,unique_payloads:m.payloads,modeled_total_bytes:m.bytes+membershipBytes,exact_reconstruction:true,private_only:true,no_database_writes:true,retention_authorized:false};
  }
 };
}

/** Compare two complete, independently verified private normalized snapshots.
 * This does not infer withdrawal, authorize retention, or establish physical savings.
 * Caller must establish archive provenance and current source rights first.
 */
export function compareAwinCompactSnapshots(merchant,feed,previous,current){
 const valid=s=>s&&typeof s.digest==="string"&&/^[a-f0-9]{64}$/.test(s.digest)&&
  Number.isFinite(Date.parse(s.observedAt))&&Number.isSafeInteger(s.expectedRows)&&
  s.expectedRows>=1&&s.expectedRows<=1000000&&s.rows&&typeof s.rows[Symbol.iterator]==="function";
 if(!valid(previous)||!valid(current)||previous.digest===current.digest||
  Date.parse(current.observedAt)<=Date.parse(previous.observedAt))throw Error("compact_comparison_manifest");
 const pool=createCompactPayloadPool("awin:"+merchant+":"+feed,"general-awin-v1");
 let originalBytes=0,membershipBytes=0;
 function ingest(snapshot){
  const members=new Map();
  for(const row of snapshot.rows){
   const p=splitGeneralAwin(row,merchant,feed),text=canonicalPayload(row);
   if(canonicalPayload(restoreGeneralAwin(p))!==text)throw Error("compact_measurement_parity");
   const identity=canonicalPayload(p.identity);
   if(members.has(identity)||members.size>=snapshot.expectedRows)throw Error("compact_comparison_membership");
   const contentHash=pool.put("content",p.content),observationHash=pool.put("observation",p.observation);
   const receipt=canonicalPayload(p.receipt);
   members.set(identity,{contentHash,observationHash,receipt});
   originalBytes+=Buffer.byteLength(text);
   membershipBytes+=Buffer.byteLength(canonicalPayload({identity:p.identity,receipt:p.receipt,contentHash,observationHash}));
  }
  if(members.size!==snapshot.expectedRows)throw Error("compact_comparison_count");
  return members;
 }
 const a=ingest(previous),b=ingest(current);
 const delta={added:0,absent:0,unchanged:0,content_changed:0,observation_changed:0,both_changed:0,receipt_only:0};
 for(const [id,next] of b){
  const prior=a.get(id);
  if(!prior){delta.added++;continue;}
  const c=prior.contentHash!==next.contentHash,o=prior.observationHash!==next.observationHash;
  if(c&&o)delta.both_changed++;
  else if(c)delta.content_changed++;
  else if(o)delta.observation_changed++;
  else if(prior.receipt!==next.receipt)delta.receipt_only++;
  else delta.unchanged++;
 }
 for(const id of a.keys())if(!b.has(id))delta.absent++;
 const m=pool.metrics();
 return {previous_rows:a.size,current_rows:b.size,delta,original_payload_bytes:originalBytes,unique_payload_bytes:m.bytes,membership_bytes:membershipBytes,modeled_total_bytes:m.bytes+membershipBytes,unique_payloads:m.payloads,exact_reconstruction:true,private_only:true,no_database_writes:true,retention_authorized:false,absence_withdrawal_authorized:false};
}
