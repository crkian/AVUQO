import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const source=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
const body=source.slice(source.indexOf("async function runPrivatePneus(){")).replace("pending[0] as Job","pending[0]");
async function exercise({capture="true",recovery="false",pause="true",replay="false",pending=[],recovered=null,fail=false,credentials=true,gate="ready"}={}){
 const calls=[];
 const q={select(){return this},eq(){return this},in(){return this},order(){return this},async limit(){return {data:pending,error:null}}};
 const result=await runInNewContext(body+"\nrunPrivatePneus();",{
  process:{env:{AWIN_AUTO_IMPORT_ENABLED:"true",PNEUS_COMPACT_CAPTURE_ENABLED:capture,PNEUS_COMPACT_CAPTURE_RECOVERY_ENABLED:recovery,PNEUS_NEW_SNAPSHOT_CAPTURE_PAUSED:pause,PNEUS_COMPACT_REPLAY_ENABLED:replay,AWIN_DATAFEED_API_KEY:credentials?"synthetic-test-key":undefined,AWIN_PUBLISHER_ID:"3135746"}},
  createAdminClient:()=>({from(){return q}}),readySource:async()=>gate,
  PNEUS_ADVERTISER_ID:"15236",PNEUS_FEED_ID:"26513",
  processSnapshot:async()=>{calls.push("legacy-resume");return {status:"legacy-resumed"}},
  resumePendingCompactCapture:async()=>{calls.push("recover");if(fail)throw Error("compact_capture_discovery_failed");return recovered},
  registerFreshCompactCapture:async()=>{calls.push("register");return {status:"registered"}},
  stageSnapshot:async()=>{calls.push("legacy-capture");return {status:"legacy"}},
  replayCompactArchive:async()=>{calls.push("replay");return {status:"replayed"}},
  response:(payload,http=200)=>({payload,http})
 });
 return {result,calls};
}
test("legacy drain and compact recovery precede fresh capture",async()=>{
 assert.deepEqual((await exercise({pending:[{state:"retryable"}]})).calls,["legacy-resume"]);
 assert.deepEqual((await exercise({recovered:{status:"resumed"}})).calls,["recover"]);
 assert.deepEqual((await exercise()).calls,["recover","register"]);
});
test("compact modes fail closed without legacy fallback",async()=>{
 for(const options of [{pause:"false"},{replay:"true"},{fail:true},{credentials:false}]){
  const {result,calls}=await exercise(options);
  assert.equal(result.http,503);assert.ok(!calls.includes("legacy-capture"));assert.ok(!calls.includes("register"));
 }
 const blocked=await exercise({gate:"denied"});assert.equal(blocked.result.payload.status,"blocked");assert.deepEqual(blocked.calls,[]);
});
test("recovery-only and disabled modes retain original capture interlock",async()=>{
 assert.deepEqual((await exercise({capture:"false",recovery:"true"})).calls,["recover"]);
 assert.deepEqual((await exercise({capture:"false"})).calls,[]);
 assert.deepEqual((await exercise({capture:"false",pause:"false"})).calls,["legacy-capture"]);
});
