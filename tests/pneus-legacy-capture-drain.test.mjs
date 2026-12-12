import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {execFileSync} from "node:child_process";
import {resolve} from "node:path";
const legacy=resolve(process.env.LEGACY_DRAIN_ROOT??"legacy-drain-base");
const route="app/api/internal/awin-pneus-private-import/route.ts";
const patch=resolve("docs/release/pneus-legacy-capture-drain.patch");
const original=execFileSync("git",["-C",legacy,"show","HEAD:"+route],{encoding:"utf8"});
const blob=execFileSync("git",["-C",legacy,"rev-parse","HEAD:"+route],{encoding:"utf8"}).trim();
assert.equal(blob,"26184e0e2d3fab4b684c305fae4f55bfb6725087");
const applied=readFileSync(resolve(legacy,route),"utf8");
// The actual patch must apply cleanly to the pinned legacy worker; no
// changes outside the exact four-line capture guard are allowed.
const additions=readFileSync(patch,"utf8").split("\n").filter(x=>x.startsWith("+")&&!x.startsWith("+++")).map(x=>x.slice(1));
assert.equal(additions.length,4);
assert.equal(applied.replace(additions.join("\n")+"\n",""),original);
assert.ok(!applied.includes("normalization_version"));
const start=applied.indexOf("async function runPrivatePneus(){");
assert.ok(start>0);
const body=applied.slice(start).replace("pending[0] as Job","pending[0]");
async function exercise({pause="true",pending=[],gate="ready",enabled="true",lookupError=false,credentials=true}={}){
 const calls=[];
 const query={
  select(s){assert.ok(!s.includes("normalization_version"));calls.push("lookup");return this},
  eq(k,v){assert.ok((k==="advertiser_id"&&v==="15236")||(k==="feed_id"&&v==="26513"));return this},
  in(k,v){assert.equal(k,"state");assert.deepEqual(Array.from(v),["snapshot_ready","running","retryable"]);return this},
  order(){return this},
  async limit(n){assert.equal(n,1);return {data:pending,error:lookupError?{code:"unavailable"}:null}}
 };
 const db={from(t){assert.equal(t,"awin_bulk_import_jobs");return query}};
 const result=await runInNewContext(body+"\nrunPrivatePneus();",{
  process:{env:{AWIN_AUTO_IMPORT_ENABLED:enabled,PNEUS_NEW_SNAPSHOT_CAPTURE_PAUSED:pause,AWIN_DATAFEED_API_KEY:credentials?"synthetic-test-key":undefined,AWIN_PUBLISHER_ID:credentials?"3135746":undefined}},
  createAdminClient:()=>db,
  readySource:async()=>{calls.push("source");return gate},
  PNEUS_ADVERTISER_ID:"15236",PNEUS_FEED_ID:"26513",
  processSnapshot:async(_db,job)=>{calls.push("resume");return {status:"resumed",job_id:job.id}},
  stageSnapshot:async()=>{calls.push("capture");return {status:"snapshot_ready"}},
  response:(payload,http=200)=>({payload,http})
 });
 return {result,calls};
}
test("paused legacy worker drains existing jobs before refusing new captures",async()=>{
 for(const state of ["snapshot_ready","retryable","running"]){
  const {result,calls}=await exercise({pending:[{id:"existing",state,lease_expires_at:null}]});
  assert.equal(result.payload.status,"resumed");assert.deepEqual(calls,["source","lookup","resume"]);
 }
 const {result,calls}=await exercise();
 assert.equal(result.payload.status,"pneus_new_capture_paused");assert.equal(result.payload.no_product_downloads,true);
 assert.deepEqual(calls,["source","lookup"]);
});
test("active lease, source gate, failed lookup and global disable remain fail closed",async()=>{
 const active=await exercise({pending:[{id:"existing",state:"running",lease_expires_at:new Date(Date.now()+60000).toISOString()}]});
 assert.equal(active.result.payload.status,"already_running");assert.deepEqual(active.calls,["source","lookup"]);
 const blocked=await exercise({gate:"permission_revoked"});
 assert.equal(blocked.result.payload.status,"blocked");assert.deepEqual(blocked.calls,["source"]);
 const missing=await exercise({lookupError:true});assert.equal(missing.result.http,503);assert.deepEqual(missing.calls,["source","lookup"]);
 const off=await exercise({enabled:"false"});assert.equal(off.result.payload.status,"disabled");assert.deepEqual(off.calls,[]);
});
test("unpaused capture follows original credential gate, no override of ordinary source controls",async()=>{
 const ok=await exercise({pause:"false"});assert.equal(ok.result.payload.status,"snapshot_ready");assert.deepEqual(ok.calls,["source","lookup","capture"]);
 const missing=await exercise({pause:"false",credentials:false});assert.equal(missing.result.http,503);assert.deepEqual(missing.calls,["source","lookup"]);
});
