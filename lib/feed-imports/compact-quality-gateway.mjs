import {createHash} from "node:crypto";
import {canonicalPayload} from "./compact-payload.mjs";
import {compactBatches} from "./compact-resume.mjs";

// Offline preflight only. The archive and current rights must be checked by
// existing trusted server-side source controls. No publication or deletion.
const reasons=new Set(["missing_identity","invalid_record","duplicate_exact","identity_conflict","source_mismatch","adapter_rejected","oversized_record"]);
export function createCompactQualityGateway({scope,version,digest,authorize,inspect,maxRecords=1000000}){
 if(typeof scope!=="string"||!/^[A-Za-z0-9:_-]{1,200}$/.test(scope)||typeof version!=="string"||!/^[A-Za-z0-9:_-]{1,200}$/.test(version)||typeof digest!=="string"||!/^[a-f0-9]{64}$/.test(digest)||typeof authorize!=="function"||typeof inspect!=="function"||!Number.isSafeInteger(maxRecords)||maxRecords<1||maxRecords>1000000)throw Error("invalid_quality_contract");
 const binding=Object.freeze({scope,version,digest});
 const seen=new Map(),counts=Object.create(null);
 let scanned=0,accepted=0,excluded=0,finished=false,failed=false,busy=false;
 async function gate(){
  if(failed||finished)throw Error("quality_gateway_closed");
  try{if(await authorize(binding)!==true)throw Error("compact_source_not_authorized");}
  catch{failed=true;throw Error("compact_source_not_authorized");}
 }
 function reject(reason){counts[reason]=(counts[reason]??0)+1;excluded++;return {disposition:"excluded",reason};}
 async function acceptOne(record){
  await gate();
  if(++scanned>maxRecords){failed=true;throw Error("quality_record_limit");}
  let verdict;
  try{verdict=await inspect(record,binding);}catch{failed=true;throw Error("quality_adapter_failed");}
  await gate();
  if(verdict?.disposition==="excluded"){
   if(!reasons.has(verdict.reason)||["identity_conflict","source_mismatch","duplicate_exact"].includes(verdict.reason)){failed=true;throw Error("quality_invalid_verdict");}
   return reject(verdict.reason);
  }
  if(verdict?.disposition!=="accepted"||!verdict.parts){failed=true;throw Error("quality_invalid_verdict");}
  const p=verdict.parts;
  let identity,encoded;
  try{
   if(Object.keys(p).sort().join(",")!=="content,identity,observation,receipt"||!p.identity||Object.getPrototypeOf(p.identity)!==Object.prototype||!Object.keys(p.identity).length||Object.values(p.identity).some(v=>typeof v!=="string"||!v.trim()))throw Error("identity");
   Array.from(compactBatches([p]));
   identity=canonicalPayload(p.identity);
   encoded=canonicalPayload(p);
  }catch{failed=true;throw Error("quality_invalid_envelope");}
  if(Buffer.byteLength(identity)>768||Buffer.byteLength(encoded)>600000){failed=true;throw Error("quality_payload_limit");}
  const key=createHash("sha256").update(identity).digest("hex");
  const hash=createHash("sha256").update(encoded).digest("hex");
  if(seen.has(key)){
   if(seen.get(key)!==hash){failed=true;throw Error("quality_identity_conflict");}
   return reject("duplicate_exact");
  }
  seen.set(key,hash);accepted++;
  return {disposition:"accepted",parts:JSON.parse(encoded)};
 }
 async function finishOne(expectedScanned){
  await gate();
  if(!Number.isSafeInteger(expectedScanned)||expectedScanned!==scanned||scanned!==accepted+excluded){failed=true;throw Error("quality_count_mismatch");}
  finished=true;
  return {scanned,accepted,excluded,reasons:{...counts},privateOnly:true,noPublication:true,retentionAuthorized:false,absenceWithdrawalAuthorized:false};
 }
 async function exclusive(fn){
  if(busy){failed=true;throw Error("quality_concurrent_call");}
  busy=true;
  try{return await fn();}finally{busy=false;}
 }
 return {accept:record=>exclusive(()=>acceptOne(record)),finish:expected=>exclusive(()=>finishOne(expected))};
}
