import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import {capturePrivateTyresUkArchive} from "../lib/awin/tyres-uk-private-archive-capture.mjs";
import {replayPrivateTyresUkArchive} from "../lib/awin/tyres-uk-private-archive-replay.mjs";
import {verifyTyresUkArchive} from "../lib/awin/tyres-uk-archive-verification.mjs";
import {verifiedTyresUkRow} from "../lib/awin/tyres-uk-current-row.mjs";
const sha=b=>createHash("sha256").update(b).digest("hex");
const header=["merchant_id","merchant_product_id","product_name","search_price","currency","aw_deep_link","merchant_image_url","stock_status","in_stock"];
const row=i=>["12715","sku-"+i,"Synthetic tyre", "12.50","GBP","https://www.awin1.com/pclick.php?m=12715&a=3135746&p=synthetic","https://static.tyres.net/synthetic.jpg","in_stock","1"];
function fixture({duplicate=false,foreign=false,compressed=false}={}){
 const rows=Array.from({length:1000},(_,i)=>row(i));
 if(duplicate)rows[999]=rows[0];
 if(foreign)rows[999][0]="15236";
 const raw=Buffer.from([header,...rows].map(x=>x.join(",")).join("\n")+"\n");
 const bytes=compressed?gzipSync(raw):raw;
 const digest=sha(bytes),rawRowSha256=sha(JSON.stringify(["avuqo-tyres-uk-csv-row-v1",digest,header,rows[0]]));
 const product=verifiedTyresUkRow(header,rows[0]);
 assert.ok(product,"synthetic row must satisfy existing normalizer");
 const {sku,...fields}=product;
 return {bytes,expected:{digest,advertiserId:"12715",feedId:"93988",rowCount:1000},target:{sku,rawRowSha256,capturedPayload:{...fields,source_row_sha256:rawRowSha256}}};
}
test("exact plain and compressed archives replay without write authority",async()=>{
 for(const compressed of [false,true]){
 const {bytes,expected,target}=fixture({compressed});
 const result=await verifyTyresUkArchive(bytes,expected,[target]);
 assert.equal(result.matches.length,1);
 assert.equal(result.rowCount,1000);
 assert.equal(result.productionWriteAuthorized,false);
 }
});
test("wrong bytes, source scope, count and row fingerprint fail closed",async()=>{
 const {bytes,expected,target}=fixture();
 await assert.rejects(verifyTyresUkArchive(Buffer.concat([bytes,Buffer.from("x")]),expected,[target]),/archive_binding_invalid/);
 await assert.rejects(verifyTyresUkArchive(bytes,{...expected,feedId:"26513"},[target]),/archive_binding_invalid/);
 await assert.rejects(verifyTyresUkArchive(bytes,{...expected,rowCount:1001},[target]),/archive_count_or_target_mismatch/);
 await assert.rejects(verifyTyresUkArchive(bytes,expected,[{...target,rawRowSha256:"b".repeat(64)}]),/archive_target_mismatch/);
 await assert.rejects(verifyTyresUkArchive(bytes,expected,[{...target,sku:"absent"}]),/archive_count_or_target_mismatch/);
 await assert.rejects(verifyTyresUkArchive(bytes,expected,[target,target]),/target_invalid/);
});
test("duplicate or foreign supplier row invalidates entire archive",async()=>{
 for(const options of [{duplicate:true},{foreign:true}]){
 const {bytes,expected,target}=fixture(options);
 await assert.rejects(verifyTyresUkArchive(bytes,expected,[target]),/archive_row_invalid/);
 }
});
test("correct raw hash does not authenticate altered captured product",async()=>{
 const {bytes,expected,target}=fixture();
 for(const patch of [{price:99},{stock:"low_stock"},{technical_candidate:{verified:true}},{link:"https://example.invalid/"}]){
 await assert.rejects(verifyTyresUkArchive(bytes,expected,[{...target,capturedPayload:{...target.capturedPayload,...patch}}]),/archive_capture_mismatch/);
 }
});

function privateReplayFixture(options={}){
 const {bytes,expected,target}=fixture();
 const manifest={...expected,format:"csv"};
 const origin="https://synthetic.supabase.co";
 const key="awin/12715/93988/"+manifest.digest+".csv";
 const signedUrl=origin+"/storage/v1/object/sign/awin-bulk-private-snapshots/"+key+"?token=synthetic";
 let reads=0,checks=0;
 const storage={
  getBucket:async id=>{assert.equal(id,"awin-bulk-private-snapshots");return {data:{id,public:options.publicBucket??false}};},
  from:id=>{assert.equal(id,"awin-bulk-private-snapshots");return {createSignedUrl:async(k,ttl)=>{assert.equal(k,key);assert.equal(ttl,120);return {data:{signedUrl:options.signedUrl??signedUrl}};}};}
 };
 const sourceAllowed=async()=>{checks++;return !options.blocked&&!(options.revokeAfter&&checks>1);};
 const fetcher=async(url,init)=>{reads++;assert.equal(String(url),signedUrl);assert.equal(init.redirect,"error");assert.equal(init.cache,"no-store");return new Response(options.body??bytes,{status:options.status??200,headers:options.headers});};
 return {args:{storage,origin,manifest,targets:[target],sourceAllowed,fetcher},reads:()=>reads,checks:()=>checks};
}
test("private archive signed retrieval uses exact bucket and key and rechecks rights",async()=>{
 const f=privateReplayFixture();
 const result=await replayPrivateTyresUkArchive(f.args);
 assert.equal(result.privateStorageReadVerified,true);
 assert.equal(result.productionWriteAuthorized,false);
 assert.equal(f.reads(),1);assert.equal(f.checks(),2);
});
test("unsafe signed storage links and public bucket rejected before network",async()=>{
 for(const options of [
 {signedUrl:"https://evil.invalid/archive?token=x"},
 {signedUrl:"https://synthetic.supabase.co/storage/v1/object/sign/awin-bulk-private-snapshots/wrong?token=x"},
 {publicBucket:true},{blocked:true}
 ]){
 const f=privateReplayFixture(options);
 await assert.rejects(replayPrivateTyresUkArchive(f.args),/unsafe_storage_read_url|private_bucket_unavailable|source_control_blocked/);
 assert.equal(f.reads(),0);
 }
});
test("failed, oversized, modified archive or revoked rights cannot produce verification",async()=>{
 for(const [options,error] of [
 [{status:404},/archive_read_unavailable/],
 [{headers:{"content-length":String(37*1024*1024)}},/archive_size_invalid/],
 [{body:Buffer.from("tampered")},/archive_binding_invalid/],
 [{revokeAfter:true},/source_control_blocked/]
 ]){
 const f=privateReplayFixture(options);
 await assert.rejects(replayPrivateTyresUkArchive(f.args),error);
 }
});

function captureFixture(options={}){
 const {bytes}=fixture();
 const f=privateReplayFixture(options);
 const originalFrom=f.args.storage.from;
 let uploads=0,permissionChecks=0;
 f.args.storage.from=id=>({...originalFrom(id),upload:async(key,body,settings)=>{
  uploads++;assert.equal(key,"awin/12715/93988/"+f.args.manifest.digest+".csv");
  assert.deepEqual(body,bytes);assert.equal(settings.upsert,false);assert.equal(settings.contentType,"text/csv");
  return {error:options.uploadError??null};
 }});
 const retentionAllowed=async()=>{permissionChecks++;return !options.noRetention&&!(options.revokeBeforeUpload&&permissionChecks>1);};
 return {args:{...f.args,bytes,retentionAllowed},uploads:()=>uploads,reads:f.reads};
}
test("archive capture performs immutable upload and independent readback",async()=>{
 for(const uploadError of [null,{statusCode:"409"}]){
 const f=captureFixture({uploadError});
 const result=await capturePrivateTyresUkArchive(f.args);
 assert.equal(result.duplicateObject,Boolean(uploadError));
 assert.equal(result.privateStorageReadVerified,true);
 assert.equal(result.productionWriteAuthorized,false);
 assert.equal(f.uploads(),1);assert.equal(f.reads(),1);
 }
});
test("capture refuses missing retention, changed rights, public bucket and incorrect bytes before upload",async()=>{
 for(const options of [{noRetention:true},{revokeBeforeUpload:true},{publicBucket:true},{blocked:true}]){
 const f=captureFixture(options);
 await assert.rejects(capturePrivateTyresUkArchive(f.args),/archive_retention_blocked|private_bucket_unavailable/);
 assert.equal(f.uploads(),0);
 }
 const f=captureFixture();
 await assert.rejects(capturePrivateTyresUkArchive({...f.args,bytes:Buffer.from("wrong")}),/archive_binding_invalid/);
 assert.equal(f.uploads(),0);
});
test("capture rejects unverified duplicate object and failed upload",async()=>{
 const corrupt=captureFixture({uploadError:{statusCode:"409"},body:Buffer.from("wrong")});
 await assert.rejects(capturePrivateTyresUkArchive(corrupt.args),/archive_binding_invalid/);
 assert.equal(corrupt.reads(),1);
 const denied=captureFixture({uploadError:{statusCode:"403"}});
 await assert.rejects(capturePrivateTyresUkArchive(denied.args),/archive_upload_failed/);
 assert.equal(denied.reads(),0);
});
