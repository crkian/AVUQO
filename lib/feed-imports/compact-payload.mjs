import {createHash} from "node:crypto";

// Private, provider-neutral payload primitives. No I/O or publication authority.
// Adapter-defined boundaries keep source evidence and mutable observations separate.
export function canonicalPayload(value,depth=0){
 if(depth>64)throw Error("compact_depth_limit");
 if(value===null||typeof value==="boolean"||typeof value==="string")return JSON.stringify(value);
 if(typeof value==="number"&&Number.isFinite(value)&&!Object.is(value,-0))return JSON.stringify(value);
 if(Array.isArray(value)){
  if(Object.keys(value).length!==value.length||Object.keys(value).some((k,i)=>k!==String(i)))throw Error("compact_invalid_array");
  return "["+value.map(v=>canonicalPayload(v,depth+1)).join(",")+"]";
 }
 if(value&&Object.getPrototypeOf(value)===Object.prototype){
  if(Reflect.ownKeys(value).length!==Object.keys(value).length)throw Error("compact_unsupported_value");
  return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonicalPayload(value[k],depth+1)).join(",")+"}";
 }
 throw Error("compact_unsupported_value");
}
const token=v=>typeof v==="string"&&/^[A-Za-z0-9:_-]{1,200}$/.test(v);
export function createCompactPayloadPool(scope,version){
 if(!token(scope)||!token(version))throw Error("compact_invalid_scope");
 const pool=new Map();
 const fingerprint=(kind,text)=>createHash("sha256").update(JSON.stringify(["avuqo-compact-v1",scope,version,kind,text])).digest("hex");
 function put(kind,value){
  if(!token(kind))throw Error("compact_invalid_kind");
  const text=canonicalPayload(value);
  if(Buffer.byteLength(text)>262144)throw Error("compact_payload_limit");
  const hash=fingerprint(kind,text);
  const prior=pool.get(hash);
  if(prior&&(prior.kind!==kind||prior.text!==text))throw Error("compact_hash_collision");
  if(!prior)pool.set(hash,{kind,text});
  return hash;
 }
 function get(kind,hash){
  const entry=pool.get(hash);
  if(!entry||entry.kind!==kind||fingerprint(kind,entry.text)!==hash)throw Error("compact_payload_mismatch");
  return JSON.parse(entry.text);
 }
 return {put,get,metrics:()=>({payloads:pool.size,bytes:[...pool.values()].reduce((n,x)=>n+Buffer.byteLength(x.text),0)})};
}

/** Lossless split using an explicit adapter allowlist; unknown fields remain
 * in stable content rather than being silently discarded. This is a rehearsal
 * primitive, not a source validation, retention or publication decision. */
export function splitCompactRecord(record,{identityFields,observationFields,receiptFields}){
 if(!record||Object.getPrototypeOf(record)!==Object.prototype)throw Error("compact_invalid_record");
 const groups=[identityFields,observationFields,receiptFields];
 if(groups.some(g=>!Array.isArray(g)||g.some(k=>typeof k!=="string"||!k)))throw Error("compact_invalid_contract");
 const fields=groups.flat();
 if(!identityFields.length||new Set(fields).size!==fields.length)throw Error("compact_invalid_contract");
 for(const key of identityFields)if(!Object.hasOwn(record,key)||typeof record[key]!=="string"||!record[key].trim())throw Error("compact_missing_identity");
 canonicalPayload(record);
 const select=keys=>Object.fromEntries(Object.entries(record).filter(([k])=>keys.includes(k)));
 return {identity:select(identityFields),content:Object.fromEntries(Object.entries(record).filter(([k])=>!fields.includes(k))),observation:select(observationFields),receipt:select(receiptFields)};
}
export function restoreCompactRecord(parts){
 const groups=[parts.identity,parts.content,parts.observation,parts.receipt];
 if(groups.some(g=>!g||Object.getPrototypeOf(g)!==Object.prototype))throw Error("compact_invalid_parts");
 const entries=groups.flatMap(g=>Object.entries(g));
 if(new Set(entries.map(([k])=>k)).size!==entries.length)throw Error("compact_overlapping_fields");
 const record=Object.fromEntries(entries);
 canonicalPayload(record);
 return structuredClone(record);
}
