import test from "node:test";
import assert from "node:assert/strict";
import {stageCompactArchive} from "../lib/feed-imports/compact-archive-stage.mjs";
const scope={sourceId:"source-a",merchant:"496",feed:"89987"};
const row={source_id:"source-a",id:"row-1",run_id:"run-1",source_record_id:"sku",raw_data:{feed_id:"89987"},normalized_data:{merchantExternalId:"496",description:null}};
function fixture(){
 const objects=new Map();let writes=0;
 const store={async createIfAbsent(key,data){if(objects.has(key))return "exists";objects.set(key,Buffer.from(data));writes++;return "created";},async read(key){return objects.get(key);}};
 const input={...scope,rawBytes:Buffer.from(JSON.stringify(row)),expectedRows:1,normalize:bytes=>[JSON.parse(bytes.toString())],authorize:async()=>true,store};
 return {objects,store,input,writes:()=>writes};
}
test("create-only archive, exact readback and idempotent retry",async()=>{
 const f=fixture();const a=await stageCompactArchive(f.input);const b=await stageCompactArchive(f.input);
 assert.deepEqual(a,b);assert.equal(f.writes(),2);assert.equal(f.objects.size,2);
 assert.equal(a.exactArchiveBytesVerified,true);assert.equal(a.registryRegistered,false);assert.equal(a.production_write_authorized,false);assert.equal(a.retention_authorized,false);
});
test("foreign scope, truncated normalization and invalid duplicate fail before storage",async()=>{
 for(const normalize of [()=>[],()=>[{...row,source_id:"foreign"}],()=>[row,row]]){
  const f=fixture();await assert.rejects(stageCompactArchive({...f.input,normalize}));assert.equal(f.writes(),0);
 }
});
test("stored archive collision or changed readback is never overwritten",async()=>{
 const f=fixture();const a=await stageCompactArchive(f.input);
 f.objects.set(a.rawObjectKey,Buffer.from("corrupt"));
 await assert.rejects(stageCompactArchive(f.input),/readback_mismatch/);assert.equal(f.writes(),2);
});
test("revocation at any gate blocks subsequent operations and success",async()=>{
 for(const stop of [1,2,3,4]){
  const f=fixture();let checks=0;
  await assert.rejects(stageCompactArchive({...f.input,authorize:async()=>++checks<stop}),/authorization_denied/);
  assert.equal(f.writes(),Math.max(0,stop-2));
 }
});
