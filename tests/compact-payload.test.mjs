import test from "node:test";
import assert from "node:assert/strict";
import {canonicalPayload,createCompactPayloadPool,splitCompactRecord,restoreCompactRecord} from "../lib/feed-imports/compact-payload.mjs";

const contract={identityFields:["merchant","sku"],observationFields:["price","currency","stock"],receiptFields:["seenAt","run"]};
const row={merchant:"retailer-a",sku:"sku-1",title:"Exact product",description:"Synthetic description ".repeat(150),price:1999,currency:"GBP",stock:"in_stock",seenAt:"2026-12-05T00:00:00Z",run:"run-1",extra:{unknown:true}};
test("canonical ordering and lossless reconstruction including unknown fields",()=>{
 assert.equal(canonicalPayload({z:2,a:[1,null,true]}),canonicalPayload({a:[1,null,true],z:2}));
 const parts=splitCompactRecord(row,contract);
 assert.deepEqual(restoreCompactRecord(parts),row);
 assert.deepEqual(parts.content.extra,row.extra);
});
test("unchanged content and price reuse across 501 observations; actual changes remain distinct",()=>{
 const pool=createCompactPayloadPool("awin:retailer-a:feed-1","v1");
 const records=Array.from({length:501},(_,i)=>({...row,price:i<250?1999:1899,stock:i===500?"out_of_stock":"in_stock",run:"run-"+i,seenAt:new Date(Date.UTC(2026,11,1,0,i)).toISOString()}));
 const members=records.map(record=>{
  const p=splitCompactRecord(record,contract);
  return {identity:p.identity,receipt:p.receipt,content:pool.put("content",p.content),observation:pool.put("observation",p.observation)};
 });
 assert.equal(new Set(members.map(m=>m.content)).size,1);
 assert.equal(new Set(members.map(m=>m.observation)).size,3);
 assert.equal(pool.metrics().payloads,4);
 for(let i=0;i<records.length;i++){
  const m=members[i];
  assert.deepEqual(restoreCompactRecord({identity:m.identity,receipt:m.receipt,content:pool.get("content",m.content),observation:pool.get("observation",m.observation)}),records[i]);
 }
 const logicalBytes=records.reduce((n,r)=>n+Buffer.byteLength(canonicalPayload(r)),0);
 const rehearsalBytes=pool.metrics().bytes+Buffer.byteLength(JSON.stringify(members));
 assert.ok(rehearsalBytes<logicalBytes/4);
});
test("provider, adapter version and payload kind isolation",()=>{
 const a=createCompactPayloadPool("awin:a:f","v1"),b=createCompactPayloadPool("awin:b:f","v1"),c=createCompactPayloadPool("awin:a:f","v2");
 const value={title:"same"};
 const hash=a.put("content",value);
 assert.notEqual(b.put("content",value),hash);
 assert.notEqual(c.put("content",value),hash);
 assert.notEqual(a.put("observation",value),hash);
 assert.throws(()=>b.get("content",hash),/compact_payload_mismatch/);
 assert.throws(()=>a.get("observation",hash),/compact_payload_mismatch/);
 const copy=a.get("content",hash);copy.title="changed";
 assert.deepEqual(a.get("content",hash),value);
});
test("fail closed for invalid identity, overlapping contract, unsupported data and oversized payload",()=>{
 assert.throws(()=>splitCompactRecord({...row,sku:""},contract),/compact_missing_identity/);
 assert.throws(()=>splitCompactRecord(row,{...contract,receiptFields:["sku"]}),/compact_invalid_contract/);
 assert.throws(()=>restoreCompactRecord({identity:{sku:"a"},content:{sku:"b"},observation:{},receipt:{}}),/compact_overlapping_fields/);
 for(const bad of [undefined,NaN,Infinity,-0,new Date(),[,,],{x:undefined},1n])assert.throws(()=>canonicalPayload(bad));
 assert.throws(()=>createCompactPayloadPool("","v1"),/compact_invalid_scope/);
 const pool=createCompactPayloadPool("awin:a:f","v1");
 assert.throws(()=>pool.put("content","x".repeat(262145)),/compact_payload_limit/);
 assert.equal(pool.metrics().payloads,0);
});
