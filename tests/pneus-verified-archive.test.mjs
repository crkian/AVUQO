import test from "node:test";
import assert from "node:assert/strict";
import {gzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import {readVerifiedPneusArchive,readVerifiedPneusCapture,assessPneusArchiveParity} from "../lib/awin/pneus-verified-archive.mjs";
import {preparePneusUkGbpBatch,pneusPrivateObjectKey,PNEUS_PRIVATE_BUCKET} from "../lib/awin/pneus-online-private.ts";
const header=["merchant_id","merchant_product_id","product_name","search_price","in_stock","last_updated","description","delivery_cost","aw_deep_link"];
const rows=["a","b"].map(sku=>["15236",sku,"Synthetic tyre","89.99","1","2026-11-24","Synthetic description","5.00","https://www.awin1.com/pclick.php?m=15236&a=3135746&p=123"]);
const plain=Buffer.from([header,...rows].map(x=>x.join(",")).join("\n")+"\n");
const compressed=gzipSync(plain);
const digest=createHash("sha256").update(plain).digest("hex");
const job={snapshot_sha256:digest,snapshot_object_key:pneusPrivateObjectKey(digest),validated_total:2,committed_rows:2,normalization_version:"gbp_v2",created_at:"2026-11-25T08:46:00Z"};
const input={compressed,sha256:digest,expectedRows:2,observedAt:job.created_at,normalizationVersion:"gbp_v2"};
const historical=preparePneusUkGbpBatch("15236","26513",header,rows);
function storage(bytes=compressed,isPublic=false){
 return {async getBucket(id){assert.equal(id,PNEUS_PRIVATE_BUCKET);return {data:{id,public:isPublic}};},from(id){assert.equal(id,PNEUS_PRIVATE_BUCKET);return {async download(key,opts,fetchOpts){assert.equal(key,job.snapshot_object_key);assert.equal(fetchOpts.cache,"no-store");return {data:new Blob([bytes])};}};}};
}
test("existing private archive read verifies compressed and expanded bytes",async()=>{
 const r=await readVerifiedPneusArchive(storage(),job,async()=>true);
 assert.deepEqual(Buffer.from(r.compressed),compressed);
 assert.equal(r.storedDigest,createHash("sha256").update(compressed).digest("hex"));assert.equal(r.expandedBytes,plain.length);
});
test("reject public bucket, wrong archive, unbound job, revocation",async()=>{
 await assert.rejects(readVerifiedPneusArchive(storage(compressed,true),job,async()=>true),/bucket_not_private/);
 await assert.rejects(readVerifiedPneusArchive(storage(gzipSync("wrong")),job,async()=>true),/digest_mismatch/);
 await assert.rejects(readVerifiedPneusArchive(storage(),{...job,committed_rows:1},async()=>true),/binding_invalid/);
 let checks=0;await assert.rejects(readVerifiedPneusArchive(storage(),job,async()=>++checks===1),/permission_revoked/);
});
test("real normalizer parity reports aggregates and rejects duplicate or incomplete history",async()=>{
 const r=await assessPneusArchiveParity(input,historical,async()=>true);
 assert.equal(r.rows,2);assert.equal(r.exactParity,true);assert.equal(r.mismatches,0);assert.equal(r.production_write_authorized,false);
 const changed=await assessPneusArchiveParity(input,[{...historical[0],title:"changed"},historical[1]],async()=>true);
 assert.equal(changed.exactParity,false);assert.equal(changed.mismatches,1);
 await assert.rejects(assessPneusArchiveParity(input,[historical[0]],async()=>true),/count_mismatch/);
 await assert.rejects(assessPneusArchiveParity(input,[historical[0],historical[0]],async()=>true),/identity_mismatch/);
});

test("fresh compact capture verifies archive without a completed legacy job",async()=>{
 const {committed_rows,...manifest}=job;
 const r=await readVerifiedPneusCapture(storage(),manifest,async()=>true);
 assert.equal(r.expandedBytes,plain.length);
 await assert.rejects(readVerifiedPneusArchive(storage(),manifest,async()=>true),/binding_invalid/);
 await assert.rejects(readVerifiedPneusCapture(storage(),job,async()=>true),/binding_invalid/);
 await assert.rejects(readVerifiedPneusCapture(storage(),{...manifest,normalization_version:"legacy"},async()=>true),/binding_invalid/);
 await assert.rejects(readVerifiedPneusCapture(storage(),{...manifest,validated_total:3},async()=>true),/count_mismatch/);
 await assert.rejects(readVerifiedPneusCapture(storage(compressed,true),manifest,async()=>true),/bucket_not_private/);
 let checks=0;
 await assert.rejects(readVerifiedPneusCapture(storage(),manifest,async()=>++checks<3),/permission_revoked/);
});
