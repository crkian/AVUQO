import {canonicalPayload,createCompactPayloadPool} from "./compact-payload.mjs";
// Explicit field selection, no recursive heuristics or implicit field deletion.
// Pool must be scoped to a verified source, merchant and feed by the trusted caller.
const fields={raw_data:["permitted_image_gallery","catalogue_classification"],normalized_data:["description","raw"]};
const plain=v=>v!==null&&typeof v==="object"&&Object.getPrototypeOf(v)===Object.prototype;
export function createNestedAwinReplay({sourceId,merchant,feed}){
 if(typeof sourceId!=="string"||!/^[A-Za-z0-9_-]{1,100}$/.test(sourceId)||typeof merchant!=="string"||!/^\d{1,12}$/.test(merchant)||typeof feed!=="string"||!/^[A-Za-z0-9_-]{1,30}$/.test(feed))throw Error("nested_scope_invalid");
 const pool=createCompactPayloadPool("awin:"+sourceId+":"+merchant+":"+feed,"nested-ingestion-v1");
 function validate(row){
  if(!plain(row)||row.source_id!==sourceId||!plain(row.raw_data)||!plain(row.normalized_data)||row.raw_data.feed_id!==feed||row.normalized_data.merchantExternalId!==merchant||typeof row.id!=="string"||!row.id||typeof row.run_id!=="string"||!row.run_id||typeof row.source_record_id!=="string"||!row.source_record_id)throw Error("nested_scope_mismatch");
 }
 function split(row){
  validate(row);canonicalPayload(row);
  const remainder=structuredClone(row),refs={};
  for(const [group,keys] of Object.entries(fields))for(const key of keys){
   if(!Object.hasOwn(remainder[group],key))continue;
   const kind=group+":"+key;
   refs[kind]=pool.put(kind,remainder[group][key]);
   delete remainder[group][key];
  }
  return {remainder,refs};
 }
 function restore(parts){
  if(!plain(parts)||!plain(parts.refs)||!plain(parts.remainder)||Object.keys(parts).sort().join(",")!=="refs,remainder")throw Error("nested_invalid_envelope");
  validate(parts.remainder);canonicalPayload(parts);
  const row=structuredClone(parts.remainder);
  for(const [kind,hash] of Object.entries(parts.refs)){
   const [group,key,...extra]=kind.split(":");
   if(extra.length||!Object.hasOwn(fields,group)||!fields[group].includes(key)||Object.hasOwn(row[group],key)||typeof hash!=="string"||!/^[a-f0-9]{64}$/.test(hash))throw Error("nested_invalid_reference");
   Object.defineProperty(row[group],key,{value:pool.get(kind,hash),enumerable:true,writable:true,configurable:true});
  }
  return row;
 }
 function measure(rows,expected){
  if(!Number.isSafeInteger(expected)||expected<1||expected>25000||pool.metrics().payloads!==0)throw Error("nested_measurement_invalid");
  let count=0,original=0,membership=0;
  const ids=new Set();
  for(const row of rows){
   if(++count>expected||ids.has(row.id))throw Error("nested_duplicate_or_count");
   ids.add(row.id);
   const parts=split(row),encoded=canonicalPayload(row);
   if(canonicalPayload(restore(parts))!==encoded)throw Error("nested_parity_failure");
   original+=Buffer.byteLength(encoded);membership+=Buffer.byteLength(canonicalPayload(parts));
  }
  if(count!==expected)throw Error("nested_count_mismatch");
  const m=pool.metrics();
  return {rows:count,original_payload_bytes:original,unique_payload_bytes:m.bytes,membership_bytes:membership,modeled_total_bytes:m.bytes+membership,exact_reconstruction:true,private_only:true,no_database_writes:true,retention_authorized:false};
 }
 return {split,restore,measure};
}
