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
 writer.append=async(...args)=>{await append(...args);throw Error("interrupted");};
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

test("database adapter maps exact RPC operations and redacts upstream errors",async()=>{
 const {createPneusCompactDbTransport}=await import("../lib/awin/pneus-compact-db-transport.mjs");
 const calls=[],m={digest:"a".repeat(64),version:"gbp_v2",expected_rows:1,expected_excluded:0,observed_at:"2026-11-25T12:46:00Z"};
 const client={async rpc(name,args){calls.push({name,args});return {data:args.p_operation==="begin"?true:args.p_operation==="seal"?1:{},error:null};}};
 const writer=createPneusCompactDbTransport(client);
 assert.equal(await writer.begin(m),true);
 await writer.checkpoint(m);await writer.append(m,0,[{merchant_product_id:"synthetic"}]);assert.equal(await writer.seal(m),1);
 assert.deepEqual(calls.map(x=>x.name),Array(4).fill("pneus_compact_private_write"));
 assert.deepEqual(calls.map(x=>x.args.p_operation),["begin","checkpoint","append","seal"]);
 assert.deepEqual(calls[0].args,{p_operation:"begin",p_digest:m.digest,p_version:m.version,p_expected_rows:1,p_expected_excluded:0,p_observed:m.observed_at});
 assert.deepEqual(calls[2].args,{p_operation:"append",p_digest:m.digest,p_version:m.version,p_sequence:0,p_rows:[{merchant_product_id:"synthetic"}]});
 const failed=createPneusCompactDbTransport({async rpc(){return {error:{message:"sensitive provider detail"}};}});
 await assert.rejects(failed.checkpoint(m),{message:"compact_db_checkpoint_failed"});
});

test("async denial prevents even manifest creation",async()=>{
 const writer=transport();let begins=0;
 const begin=writer.begin;writer.begin=async(m)=>{begins++;return begin(m);};
 const result=await resumePneusCompactSnapshot(archive(1),writer,{shouldContinue:async()=>false});
 assert.equal(result.state,"paused");assert.equal(begins,0);assert.equal(writer.chunks.length,0);
});
test("async permission withdrawal after first chunk preserves checkpoint",async()=>{
 const writer=transport(),source=archive(501);
 const result=await resumePneusCompactSnapshot(source,writer,{shouldContinue:async()=>writer.chunks.length===0});
 assert.equal(result.state,"resumable");assert.equal(result.committedRows,250);
 assert.equal(writer.chunks.length,1);
 assert.equal((await resumePneusCompactSnapshot(source,writer,{shouldContinue:async()=>true})).state,"sealed");
});
test("async permission withdrawal before sealing leaves complete unsealed snapshot",async()=>{
 const writer=transport(),source=archive(1);
 const result=await resumePneusCompactSnapshot(source,writer,{shouldContinue:async()=>writer.chunks.length===0});
 assert.equal(result.state,"resumable");assert.equal(result.committedRows,1);
 assert.equal((await writer.checkpoint()).sealed,false);
 assert.equal((await resumePneusCompactSnapshot(source,writer)).state,"sealed");
});
test("permission lookup rejection fails closed",async()=>{
 const writer=transport();
 await assert.rejects(resumePneusCompactSnapshot(archive(1),writer,{shouldContinue:async()=>{throw Error("permission lookup failed");}}),/permission lookup failed/);
 assert.equal(writer.chunks.length,0);
});
