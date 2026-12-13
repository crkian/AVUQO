import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const source=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
const body=source.slice(source.indexOf("async function runPrivatePneus(){")).replace(" as unknown as Job[]|null","").replace(" as unknown as Job[]","").replace("(columns:string)","(columns)").replace(' as unknown as Omit<Job,"normalization_version">[]|null', "");
async function exercise({capture="true",recovery="false",pause="true",replay="false",measurement="false",windowStart=undefined,pending=[],recovered=null,fail=false,credentials=true,gate="ready",lookupError=null,legacyError=null}={}){
 const calls=[];
 const lookups=[];let resumedVersion;let projection;
 const q={select(columns){projection=columns;lookups.push(columns);return this},eq(){return this},in(){return this},order(){return this},async limit(){return {data:pending,error:projection.includes("normalization_version")?lookupError:legacyError}}};
 const result=await runInNewContext(body+"\nrunPrivatePneus();",{
  process:{env:{AWIN_AUTO_IMPORT_ENABLED:"true",PNEUS_COMPACT_CAPTURE_ENABLED:capture,PNEUS_COMPACT_CAPTURE_RECOVERY_ENABLED:recovery,PNEUS_NEW_SNAPSHOT_CAPTURE_PAUSED:pause,PNEUS_COMPACT_REPLAY_ENABLED:replay,PNEUS_COMPACT_REPLAY_MEASUREMENT_ONLY:measurement,PNEUS_COMPACT_REPLAY_WINDOW_START_UTC:windowStart,AWIN_DATAFEED_API_KEY:credentials?"synthetic-test-key":undefined,AWIN_PUBLISHER_ID:"3135746"}},
  createAdminClient:()=>({from(){return q}}),readySource:async()=>gate,
  PNEUS_ADVERTISER_ID:"15236",PNEUS_FEED_ID:"26513",
  processSnapshot:async(_db,job)=>{resumedVersion=job.normalization_version;calls.push("legacy-resume");return {status:"legacy-resumed"}},
  resumePendingCompactCapture:async()=>{calls.push("recover");if(fail)throw Error("compact_capture_discovery_failed");return recovered},
  registerFreshCompactCapture:async()=>{calls.push("register");return {status:"registered"}},
  stageSnapshot:async()=>{calls.push("legacy-capture");return {status:"legacy"}},
  replayCompactArchive:async()=>{calls.push("replay");return {status:"replayed"}},
  response:(payload,http=200)=>({payload,http})
 });
 return {result,calls,lookups,resumedVersion};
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

const missingVersion={code:"42703",message:"column awin_bulk_import_jobs.normalization_version does not exist"};
test("missing version column with pause drains only existing legacy jobs",async()=>{
 const pending=await exercise({lookupError:missingVersion,pending:[{state:"retryable"}]});
 assert.deepEqual(pending.calls,["legacy-resume"]);assert.equal(pending.resumedVersion,"legacy");
 assert.equal(pending.lookups.length,2);assert.ok(!pending.lookups[1].includes("normalization_version"));
 const empty=await exercise({lookupError:missingVersion});
 assert.equal(empty.result.payload.status,"pneus_new_capture_paused");assert.deepEqual(empty.calls,[]);
 const replay=await exercise({lookupError:missingVersion,replay:"true"});assert.deepEqual(replay.calls,[]);
 const leased=await exercise({lookupError:missingVersion,pending:[{state:"running",lease_expires_at:new Date(Date.now()+60000).toISOString()}]});
 assert.equal(leased.result.payload.status,"already_running");assert.deepEqual(leased.calls,[]);
});
test("legacy fallback rejects unrelated errors, missing pause and failed fallback lookup",async()=>{
 for(const options of [{lookupError:missingVersion,pause:"false"},{lookupError:{code:"42501",message:"normalization_version"}},{lookupError:{code:"42703",message:"another_column"}},{lookupError:{code:"57014",message:"normalization_version"}},{lookupError:missingVersion,legacyError:{code:"42501"}}]){
  const result=await exercise(options);assert.equal(result.result.http,503);assert.deepEqual(result.calls,[]);
  assert.equal(result.lookups.length,options.legacyError?2:1);
 }
});

 test("measurement replay requires a current canonical UTC window and never falls through",async()=>{
 const base={capture:"false",replay:"true",measurement:"true"};
 for(const windowStart of [undefined,"invalid",new Date(Date.now()-16*60_000).toISOString(),new Date(Date.now()+60_000).toISOString(),new Date().toISOString().replace(".","_")]){
  const {result,calls}=await exercise({...base,windowStart});
  assert.equal(result.payload.status,"pneus_measurement_window_closed");
  assert.equal(result.payload.no_product_row_writes,true);assert.deepEqual(calls,[]);
 }
 const open=await exercise({...base,windowStart:new Date(Date.now()-60_000).toISOString()});
 assert.deepEqual(open.calls,["replay"]);
 const paused=await exercise({...base,pause:"false",windowStart:new Date(Date.now()-60_000).toISOString()});
 assert.equal(paused.result.http,503);assert.deepEqual(paused.calls,[]);
 });
