import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {canonicalPayload} from "../lib/feed-imports/compact-payload.mjs";
import {compactBatches,resumeCompactImport} from "../lib/feed-imports/compact-resume.mjs";
const rows=Array.from({length:501},(_,i)=>({identity:{sku:String(i)},content:{title:"synthetic"},observation:{price:25},receipt:{run:"one"}}));
const normalized_digest=createHash("sha256").update(Array.from(compactBatches(rows),b=>canonicalPayload(b)+"\n").join("")).digest("hex");
const manifest={scope:"awin:synthetic",version:"v1",digest:"a".repeat(64),normalized_digest,expected_rows:501,observed_at:"2026-01-01T00:00:00Z"};
function transport(){
 let m, sealed=false;
 const chunks=[];
 return {chunks,async begin(x){if(m)assert.deepEqual(x,m);else m=x;},async checkpoint(){return {...m,sealed,next_sequence:chunks.length,committed_rows:chunks.reduce((n,b)=>n+b.length,0)};},async append(x,q,b){assert.deepEqual(x,m);if(q<chunks.length){assert.deepEqual(b,chunks[q]);return {sequence:q,rows:b.length,reused:true};}assert.equal(q,chunks.length);assert.equal(sealed,false);chunks.push(structuredClone(b));return {sequence:q,rows:b.length,reused:false};},async seal(){sealed=true;return chunks.reduce((n,b)=>n+b.length,0);}};
}
test("bounded restart and exact receipt replay",async()=>{
 const w=transport(),replay=()=>rows;
 for(const count of [250,500,501]){
  const result=await resumeCompactImport(manifest,replay,w,{maxBatches:1});
  assert.equal(result.committedRows,count);
  assert.equal(result.state,count===501?"sealed":"resumable");
  assert.equal(result.retentionAuthorized,false);
 }
 assert.equal((await resumeCompactImport(manifest,replay,w)).state,"sealed");
 assert.deepEqual(w.chunks.map(b=>b.length),[250,250,1]);
});
test("lost response resumes without extra records",async()=>{
 const w=transport(),append=w.append;
 w.append=async(...args)=>{await append(...args);throw Error("lost reply");};
 await assert.rejects(resumeCompactImport(manifest,()=>rows,w),/lost reply/);
 w.append=append;
 assert.equal((await resumeCompactImport(manifest,()=>rows,w)).state,"sealed");
 assert.equal(w.chunks.length,3);
});
test("wrong digest, count, changed replay and stop gate fail closed",async()=>{
 const w=transport();
 await assert.rejects(resumeCompactImport({...manifest,normalized_digest:"b".repeat(64)},()=>rows,w),/compact_replay_mismatch/);
 await assert.rejects(resumeCompactImport(manifest,()=>rows.slice(1),w),/compact_replay_mismatch/);
 assert.equal((await resumeCompactImport(manifest,()=>rows,w,{shouldContinue:()=>false})).state,"paused");
 assert.equal(w.chunks.length,0);
 let pass=0;
 await assert.rejects(resumeCompactImport(manifest,()=>++pass===1?rows:rows.map(r=>({...r,observation:{price:99}})),w),/compact_replay_changed/);
 assert.equal(w.chunks.length,0);
});
test("batch validation and checkpoint identity mismatch",async()=>{
 assert.throws(()=>Array.from(compactBatches([{...rows[0],identity:{sku:""}}])),/compact_invalid_envelope/);
 assert.throws(()=>Array.from(compactBatches([{...rows[0],content:{title:"x".repeat(196609)}}])),/compact_field_limit/);
 const w=transport(),cp=w.checkpoint;
 w.checkpoint=async()=>({...await cp(),normalized_digest:"c".repeat(64)});
 await assert.rejects(resumeCompactImport(manifest,()=>rows,w),/compact_checkpoint_mismatch/);
});
