import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {COMPACT_ARCHIVE_BUCKET,createCompactPrivateStorage} from "../lib/feed-imports/compact-private-storage.mjs";
import {stageCompactArchive} from "../lib/feed-imports/compact-archive-stage.mjs";
const scope={sourceId:"source-a",merchant:"496",feed:"89987"};
const row={source_id:"source-a",id:"row-1",run_id:"run-1",source_record_id:"sku",raw_data:{feed_id:"89987"},normalized_data:{merchantExternalId:"496"}};
const bytes=Buffer.from(JSON.stringify(row));
const digest=createHash("sha256").update(bytes).digest("hex");
const key="lean-ingestion-v1/source-a/496/89987/raw/"+digest+".bin";
function fixture(){
 const objects=new Map();let writes=0;let isPublic=false;
 const client={async getBucket(id){assert.equal(id,COMPACT_ARCHIVE_BUCKET);return {data:{id,public:isPublic},error:null};},from(id){assert.equal(id,COMPACT_ARCHIVE_BUCKET);return {
  async upload(path,data,opts){assert.equal(opts.upsert,false);if(objects.has(path))return {error:{statusCode:"400",message:"Asset already exists"}};writes++;objects.set(path,Buffer.from(data));return {data:{path},error:null};},
  async download(path,opts,fetchOpts){assert.equal(fetchOpts.cache,"no-store");return objects.has(path)?{data:new Blob([objects.get(path)]),error:null}:{error:{statusCode:"404"}};}
 };}};
 return {client,objects,writes:()=>writes,public:()=>{isPublic=true;}};
}
test("complete archive staging through scoped private adapter and idempotent readback",async()=>{
 const f=fixture();const store=createCompactPrivateStorage(f.client,scope);
 const input={...scope,rawBytes:bytes,expectedRows:1,normalize:b=>[JSON.parse(b.toString())],authorize:async()=>true,store};
 const a=await stageCompactArchive(input);const b=await stageCompactArchive(input);
 assert.deepEqual(a,b);assert.equal(f.writes(),2);assert.equal(a.registryRegistered,false);
 f.objects.set(a.rawObjectKey,Buffer.from("corrupt"));await assert.rejects(stageCompactArchive(input),/readback_mismatch/);assert.equal(f.writes(),2);
});
test("scope traversal, digest mismatch, size and public bucket denied",async()=>{
 const f=fixture();const store=createCompactPrivateStorage(f.client,scope);
 for(const k of [key.replace("source-a","foreign"),key.replace("raw/","../raw/"),key+"?url=1"])await assert.rejects(store.createIfAbsent(k,bytes),/key_invalid/);
 await assert.rejects(store.createIfAbsent(key,Buffer.from("wrong")),/digest_mismatch/);
 await assert.rejects(store.createIfAbsent(key,Buffer.alloc(6000001)),/size_limit/);
 await store.createIfAbsent(key,bytes);
 await assert.rejects(store.read(key,1),/size_limit/);
 f.public();await assert.rejects(store.read(key,10000),/bucket_not_private/);
 await assert.rejects(store.createIfAbsent(key,bytes),/bucket_not_private/);
 assert.equal(f.writes(),1);
});
