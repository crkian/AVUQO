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
