// Offline verification only. Bytes must come from an independently authenticated
// archive retrieval; this function cannot establish storage provenance or grant rights.
import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import {isDeepStrictEqual} from "node:util";
import {csvRowsFromChunks} from "../feed-imports/stream-csv.ts";
import {verifiedTyresUkRow} from "./tyres-uk-current-row.mjs";
const sha=b=>createHash("sha256").update(b).digest("hex");
const validHash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export async function verifyTyresUkArchive(bytes,expected,targets){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>36*1024*1024||!validHash(expected?.digest)||sha(bytes)!==expected.digest||expected.advertiserId!=="12715"||expected.feedId!=="93988"||!Number.isInteger(expected.rowCount)||expected.rowCount<1000||expected.rowCount>100000)throw Error("archive_binding_invalid");
 if(!Array.isArray(targets)||!targets.length||targets.length>1200)throw Error("target_bound_invalid");
 const wanted=new Map();
 for(const t of targets){
  if(typeof t?.sku!=="string"||!t.sku||t.sku.length>250||wanted.has(t.sku)||!validHash(t.rawRowSha256)||!t.capturedPayload||typeof t.capturedPayload!=="object"||Array.isArray(t.capturedPayload))throw Error("target_invalid");
  wanted.set(t.sku,t);
 }
 const expanded=bytes[0]===31&&bytes[1]===139?gunzipSync(bytes,{maxOutputLength:195*1024*1024}):bytes;
 if(expanded.length>195*1024*1024)throw Error("archive_size_invalid");
 const text=new TextDecoder("utf-8",{fatal:true}).decode(expanded);
 let header=null,count=0;const seen=new Set(),matches=[];
 for await(const values of csvRowsFromChunks((async function*(){yield text;})(),",",120,20000)){
  if(!header){
   header=values.map(x=>x.trim());
   if(new Set(header).size!==header.length||!["merchant_id","merchant_product_id","product_name","search_price","currency","aw_deep_link"].every(x=>header.includes(x)))throw Error("archive_header_invalid");
   continue;
  }
  if(values.length!==header.length)throw Error("archive_row_invalid");
  const sku=values[header.indexOf("merchant_product_id")]?.trim();
  if(values[header.indexOf("merchant_id")]?.trim()!=="12715"||!sku||seen.has(sku))throw Error("archive_row_invalid");
  seen.add(sku);if(++count>expected.rowCount)throw Error("archive_count_invalid");
  const target=wanted.get(sku);if(!target)continue;
  const rawRowSha256=sha(JSON.stringify(["avuqo-tyres-uk-csv-row-v1",expected.digest,header,values]));
  const product=verifiedTyresUkRow(header,values);
  if(rawRowSha256!==target.rawRowSha256||!product)throw Error("archive_target_mismatch");
  const {sku:productSku,...fields}=product;
  if(productSku!==sku||!isDeepStrictEqual({...fields,source_row_sha256:rawRowSha256},target.capturedPayload))throw Error("archive_capture_mismatch");
  matches.push({sku,rawRowSha256,product});
 }
 if(count!==expected.rowCount||matches.length!==wanted.size)throw Error("archive_count_or_target_mismatch");
 return {digest:expected.digest,rowCount:count,matches,productionWriteAuthorized:false};
}
