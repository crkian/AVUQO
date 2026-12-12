import test from "node:test";
import assert from "node:assert/strict";
import {createCompactQualityGateway} from "../lib/feed-imports/compact-quality-gateway.mjs";
const parts={identity:{sku:"one"},content:{title:"synthetic"},observation:{price:25},receipt:{}};
const base={scope:"awin:synthetic",version:"v1",digest:"a".repeat(64),authorize:async()=>true,inspect:async record=>({disposition:"accepted",parts:record})};
test("exact duplicate and adapter rejection produce bounded counts without full records",async()=>{
 const g=createCompactQualityGateway({...base,inspect:async r=>r===null?{disposition:"excluded",reason:"missing_identity"}:{disposition:"accepted",parts:r}});
 assert.equal((await g.accept(parts)).disposition,"accepted");
 assert.deepEqual(await g.accept(parts),{disposition:"excluded",reason:"duplicate_exact"});
 assert.deepEqual(await g.accept(null),{disposition:"excluded",reason:"missing_identity"});
 const s=await g.finish(3);
 assert.deepEqual(s.reasons,{duplicate_exact:1,missing_identity:1});
 assert.equal(s.accepted,1);assert.equal(s.excluded,2);
 assert.equal(s.retentionAuthorized,false);assert.equal(s.absenceWithdrawalAuthorized,false);
 await assert.rejects(g.accept(parts),/quality_gateway_closed/);
});
test("identity conflict stops the whole snapshot",async()=>{
 const g=createCompactQualityGateway(base);
 await g.accept(parts);
 await assert.rejects(g.accept({...parts,observation:{price:24}}),/quality_identity_conflict/);
 await assert.rejects(g.finish(2),/quality_gateway_closed/);
});
test("authorization is exact and rechecked after inspection",async()=>{
 let allowed=true;
 const g=createCompactQualityGateway({...base,authorize:async b=>{assert.deepEqual(b,{scope:base.scope,version:base.version,digest:base.digest});return allowed;},inspect:async r=>{allowed=false;return {disposition:"accepted",parts:r};}});
 await assert.rejects(g.accept(parts),/compact_source_not_authorized/);
 await assert.rejects(g.finish(1),/quality_gateway_closed/);
});
test("writer-invalid envelope and count mismatch fail closed",async()=>{
 const g=createCompactQualityGateway(base);
 await assert.rejects(g.accept({...parts,content:"invalid"}),/quality_invalid_envelope/);
 const h=createCompactQualityGateway(base);
 await h.accept(parts);await assert.rejects(h.finish(2),/quality_count_mismatch/);
});
test("overlapping calls cannot complete a snapshot",async()=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const g=createCompactQualityGateway({...base,authorize:async()=>{await pending;return true;}});
 const first=g.accept(parts);
 await assert.rejects(g.finish(0),/quality_concurrent_call/);
 release();
 await assert.rejects(first,/quality_gateway_closed/);
});
