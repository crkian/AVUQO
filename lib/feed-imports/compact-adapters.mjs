import {canonicalPayload,splitCompactRecord,restoreCompactRecord} from "./compact-payload.mjs";

// Shadow adapters only. Source-specific normalisation/permission checks remain
// mandatory upstream. No write, publication, deletion or retention authority.
const terms=["rrp_price","store_price","sale_price","sale_price_effective_date","saving","savings_percent","delivery_cost","delivery_time","shipping","unit_pricing_measure","unit_pricing_base_measure","stock_quantity","valid_from","valid_to"];
const split=(obj,keys)=>[Object.fromEntries(Object.entries(obj).filter(([k])=>!keys.includes(k))),Object.fromEntries(Object.entries(obj).filter(([k])=>keys.includes(k)))];
const merge=(a,b)=>{if(Object.keys(a).some(k=>Object.hasOwn(b,k)))throw Error("compact_adapter_overlap");return {...a,...b};};
const plain=o=>o!==null&&typeof o==="object"&&Object.getPrototypeOf(o)===Object.prototype;
export function splitGeneralAwin(row,merchant,feed){
 if(!/^\d{1,9}$/.test(merchant)||typeof merchant!=="string"||typeof feed!=="string"||!/^[A-Za-z0-9_-]{1,30}$/.test(feed)||!plain(row)||!plain(row.metadata)||row.merchant_id!==merchant||row.metadata.feed_id!==feed||!plain(row.metadata.source_catalogue_fields))throw Error("compact_awin_scope");
 if(!["review","excluded"].includes(row.status)||row.metadata.permission_status!=="unverified"||row.metadata.source_description_rights_confirmed!==false||row.metadata.source_image_rights_confirmed!==false)throw Error("compact_awin_private_gate");
 const parts=splitCompactRecord(row,{identityFields:["merchant_id","merchant_product_id"],observationFields:["price","currency","status","reasons"],receiptFields:[]});
 const {metadata,...stable}=parts.content;
 const {source_catalogue_fields,...other}=metadata;
 const [stableFields,changingFields]=split(source_catalogue_fields,terms);
 const [withoutReceipt,receipt]=split(other,["source_updated_at"]);
 const [stableMetadata,changingMetadata]=split(withoutReceipt,["availability","availability_source","price_observation_kind"]);
 return structuredClone({identity:parts.identity,content:{row:stable,metadata:stableMetadata,fields:stableFields},observation:{row:parts.observation,metadata:changingMetadata,fields:changingFields},receipt});
}
export function restoreGeneralAwin(p){
 const metadata={...merge(merge(p.content.metadata,p.observation.metadata),p.receipt),source_catalogue_fields:merge(p.content.fields,p.observation.fields)};
 return restoreCompactRecord({identity:p.identity,content:merge(p.content.row,{metadata}),observation:p.observation.row,receipt:{}});
}

// General ingestion stores arbitrary provider JSON. Only explicitly configured
// top-level fields may be split; unknown data stays intact. No cross-source pool.
export function splitSourceIngestion(row,sourceId,contract){
 if(typeof sourceId!=="string"||!sourceId.trim()||!plain(row)||row.source_id!==sourceId||!plain(row.raw_data)||!plain(row.normalized_data))throw Error("compact_ingestion_scope");
 canonicalPayload(row);
 const parts=splitCompactRecord(row,{identityFields:["source_id","source_record_id"],observationFields:["status","error_message"],receiptFields:["id","run_id","received_at","processed_at"]});
 const {raw_data,normalized_data,...other}=parts.content;
 const partition=(obj,c)=>{
  if(!plain(c)||!Array.isArray(c.observationFields)||!Array.isArray(c.receiptFields)||[...c.observationFields,...c.receiptFields].some(k=>typeof k!=="string"||!k)||new Set([...c.observationFields,...c.receiptFields]).size!==c.observationFields.length+c.receiptFields.length)throw Error("compact_ingestion_contract");
  const [rest,receipt]=split(obj,c.receiptFields);
  const [content,observation]=split(rest,c.observationFields);
  return {content,observation,receipt};
 };
 const raw=partition(raw_data,contract.raw),normalized=partition(normalized_data,contract.normalized);
 return structuredClone({identity:parts.identity,content:{row:other,raw:raw.content,normalized:normalized.content},observation:{row:parts.observation,raw:raw.observation,normalized:normalized.observation},receipt:{row:parts.receipt,raw:raw.receipt,normalized:normalized.receipt}});
}
export function restoreSourceIngestion(p){
 const rebuild=k=>merge(merge(p.content[k],p.observation[k]),p.receipt[k]);
 return restoreCompactRecord({identity:p.identity,content:merge(p.content.row,{raw_data:rebuild("raw"),normalized_data:rebuild("normalized")}),observation:p.observation.row,receipt:p.receipt.row});
}
