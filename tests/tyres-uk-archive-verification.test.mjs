import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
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
