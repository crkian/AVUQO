import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import {resumePneusCompactSnapshot} from "../lib/awin/pneus-compact-resume.mjs";

function archive(count=501){
 const header=["merchant_id","merchant_product_id","product_name","search_price","in_stock","last_updated","description","delivery_cost","aw_deep_link"];
 const rows=Array.from({length:count},(_,i)=>["15236","sku-"+i,"Synthetic tyre","89.99","1","2026-11-24","Synthetic description","5.00","https://www.awin1.com/pclick.php?m=15236&a=3135746&p=123"]);
 const plain=Buffer.from([header,...rows].map(r=>r.join(",")).join("\n")+"\n");
 return {compressed:gzipSync(plain),sha256:createHash("sha256").update(plain).digest("hex"),expectedRows:count,observedAt:"2026-11-25T12:46:00Z",normalizationVersion:"gbp_v2"};
}
function transport(){
 let manifest, sealed=false;
 const chunks=[];
 return {chunks,
  async begin(m){if(manifest)assert.deepEqual(m,manifest);else manifest=m;},
  async checkpoint(){return {...manifest,sealed,next_sequence:chunks.length,committed_rows:chunks.reduce((n,c)=>n+c.length,0)};},
  async append(m,seq,rows){
   assert.deepEqual(m,manifest);
   if(seq<chunks.length){assert.deepEqual(rows,chunks[seq]);return {sequence:seq,rows:rows.length,reused:true};}
   assert.equal(sealed,false);assert.equal(seq,chunks.length);chunks.push(structuredClone(rows));
   return {sequence:seq,rows:rows.length,reused:false};
  },
  async seal(){sealed=true;return chunks.reduce((n,c)=>n+c.length,0);}
 };
}
test("compact orchestration resumes bounded writes and verifies all receipts",async()=>{
 const writer=transport(),source=archive();
 const first=await resumePneusCompactSnapshot(source,writer,{maxBatches:1});
 assert.equal(first.state,"resumable");assert.equal(first.committedRows,250);
 const second=await resumePneusCompactSnapshot(source,writer,{maxBatches:1});
 assert.equal(second.committedRows,500);
 const third=await resumePneusCompactSnapshot(source,writer,{maxBatches:1});
 assert.equal(third.state,"sealed");assert.equal(third.committedRows,501);
 assert.deepEqual(writer.chunks.map(c=>c.length),[250,250,1]);
 assert.deepEqual(await resumePneusCompactSnapshot(source,writer),third);
 assert.equal(third.retentionAuthorized,false);
 assert.equal(third.noPublication,true);
});
test("interrupted reply is recovered by rechecking exact durable receipt",async()=>{
 const writer=transport(),source=archive(251),append=writer.append;
 writer.append=async(...args)=>{const receipt=await append(...args);throw Error("interrupted");};
 await assert.rejects(resumePneusCompactSnapshot(source,writer),/interrupted/);
 assert.equal(writer.chunks.length,1);
 writer.append=append;
 assert.equal((await resumePneusCompactSnapshot(source,writer)).state,"sealed");
 assert.equal(writer.chunks.length,2);
});
test("wrong archive digest, checkpoint and receipt fail closed",async()=>{
 const source=archive(251),writer=transport();
 await assert.rejects(resumePneusCompactSnapshot({...source,sha256:"0".repeat(64)},writer),/shadow_digest_mismatch/);
 assert.equal(writer.chunks.length,0);
 const cp=writer.checkpoint;
 writer.checkpoint=async()=>({...await cp(),committed_rows:999});
 await assert.rejects(resumePneusCompactSnapshot(source,writer),/compact_writer_checkpoint_mismatch/);
 writer.checkpoint=cp;
 await resumePneusCompactSnapshot(source,writer,{maxBatches:1});
 writer.chunks[0][0].title="tampered";
 await assert.rejects(resumePneusCompactSnapshot(source,writer));
});
test("stop gate prevents writer invocation",async()=>{
 const writer=transport();
 const result=await resumePneusCompactSnapshot(archive(1),writer,{shouldContinue:()=>false});
 assert.equal(result.state,"paused");
 assert.equal(writer.chunks.length,0);
});
