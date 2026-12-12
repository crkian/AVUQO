import {canonicalPayload,createCompactPayloadPool} from "./compact-payload.mjs";
import {splitCompactRecord,restoreCompactRecord} from "./compact-payload.mjs";

// Historical DB rows are not fresh feed rows. Preserve all review fields,
// original IDs, run references and unknown metadata. No retention authority.
export function rehearseHistoricalFeedRows({merchant,feed,rows,expectedRows}){
 if(typeof merchant!=="string"||!/^[0-9]{1,12}$/.test(merchant)||typeof feed!=="string"||!/^[A-Za-z0-9_-]{1,30}$/.test(feed)||!Number.isSafeInteger(expectedRows)||expectedRows<1||expectedRows>25000)throw Error("historical_manifest_invalid");
 const pool=createCompactPayloadPool("historical-awin:"+merchant+":"+feed,"db-row-v1");
 const ids=new Set(),membership=new Set();
 let count=0,originalBytes=0,memberBytes=0;
 for(const row of rows){
  if(++count>expectedRows||row.merchant_id!==merchant||row.metadata?.feed_id!==feed||typeof row.id!=="string"||!row.id||typeof row.import_id!=="string"||!row.import_id)throw Error("historical_scope_or_count");
  const key=canonicalPayload([row.import_id,row.merchant_product_id]);
  if(ids.has(row.id)||membership.has(key))throw Error("historical_duplicate_identity");
  ids.add(row.id);membership.add(key);
  const parts=splitCompactRecord(row,{identityFields:["merchant_id","merchant_product_id"],observationFields:["price","currency","status","reasons"],receiptFields:["id","import_id","created_at","review_decision","review_notes","reviewed_by","reviewed_at"]});
  const original=canonicalPayload(row);
  const contentHash=pool.put("content",parts.content),observationHash=pool.put("observation",parts.observation);
  const restored=restoreCompactRecord({identity:parts.identity,receipt:parts.receipt,content:pool.get("content",contentHash),observation:pool.get("observation",observationHash)});
  if(canonicalPayload(restored)!==original)throw Error("historical_parity_failure");
  originalBytes+=Buffer.byteLength(original);
  memberBytes+=Buffer.byteLength(canonicalPayload({identity:parts.identity,receipt:parts.receipt,contentHash,observationHash}));
 }
 if(count!==expectedRows)throw Error("historical_count_mismatch");
 const m=pool.metrics();
 return {rows:count,original_payload_bytes:originalBytes,unique_payload_bytes:m.bytes,membership_bytes:memberBytes,modeled_total_bytes:m.bytes+memberBytes,exact_reconstruction:true,private_only:true,no_database_writes:true,retention_authorized:false};
}
