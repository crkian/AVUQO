import test from "node:test";
import assert from "node:assert/strict";
import {runPneusCompactPrivateAssessment as run} from "../lib/awin/pneus-compact-private-assessment-worker.mjs";
import {createPneusPrivateAssessmentTransport as transport} from "../lib/awin/pneus-compact-private-assessment-transport.mjs";
const now=Date.parse("2026-12-10T12:00:00Z"),digest="a".repeat(64),version="gbp_v2";
const work={manifest:{digest,version,sealed:true,expected_rows:2,observed_at:new Date(now).toISOString()},checkpoint:{digest,version,after:"",revision:0,processed:0,complete:false}};
function row(sku,explicit=true){return {sku,payload:{merchant_id:"15236",merchant_product_id:sku,title:"Synthetic tyre",price:"89.99",currency:"GBP",status:"review",metadata:{feed_id:"26513",release_approved:false,tyre_fitment_verified:false,source_image_rights_confirmed:false,source_description_rights_confirmed:false,source_currency_explicit:explicit,currency_source:explicit?"feed_column":"pneus_uk_programme_gbp_private_only",listing_kind:"physical_product",availability:"in_stock",tracking_link_verified:true,verified_awin_deep_link:"https://www.awin1.com/pclick.php?m=15236&a=3135746&p=1"}}};}
function fixture({discovery=work,receipt={status:"committed",revision:1,processed:2,after:"b",held:1,private_candidates:1},fail}={}){
 const calls=[];const db={rpc:async(name,args)=>{calls.push({name,args});if(name===fail)return {error:{message:"sensitive upstream detail"}};return {error:null,data:name==="next_pneus_private_assessment"?discovery:name==="pneus_compact_private_read"?[row("a"),row("b",false)]:receipt};}};
 return {calls,transport:transport(db)};
}
test("complete private assessment sends only references and reasons to atomic RPC",async()=>{
 const f=fixture();const result=await run({transport:f.transport,now,limit:2});
 assert.deepEqual(result,{status:"complete",processed:2,held:1,private_candidates:1,no_direct_publication:true});
 assert.deepEqual(f.calls.map(x=>x.name),["next_pneus_private_assessment","pneus_compact_private_read","commit_pneus_private_assessment"]);
 const args=f.calls[2].args;
 assert.deepEqual([args.p_digest,args.p_version,args.p_revision,args.p_after,args.p_processed],[digest,version,0,"",0]);
 assert.deepEqual(args.p_assessments.map(a=>a.disposition),["private_candidate","held"]);
 for(const a of args.p_assessments){assert.equal(a.publication_approved,false);assert.equal("payload" in a,false);assert.equal("price" in a,false);}
});
test("no work does not read or commit",async()=>{
 const f=fixture({discovery:null});assert.equal((await run({transport:f.transport,now})).status,"no_private_assessment_work");assert.equal(f.calls.length,1);
});
test("concurrent conflict reports zero committed products",async()=>{
 const f=fixture({receipt:{status:"conflict"}});assert.deepEqual(await run({transport:f.transport,now,limit:2}),{status:"conflict",processed:0,held:0,private_candidates:0,no_direct_publication:true});
});
test("malformed receipt and redacted database failures cannot report success",async()=>{
 const f=fixture({receipt:{status:"committed",revision:1,processed:2,after:"b",held:0,private_candidates:2}});await assert.rejects(run({transport:f.transport,now,limit:2}),/private_assessment_receipt_mismatch/);
 for(const name of ["next_pneus_private_assessment","pneus_compact_private_read","commit_pneus_private_assessment"]){const x=fixture({fail:name});await assert.rejects(run({transport:x.transport,now,limit:2}),e=>!e.message.includes("sensitive")&&/failed/.test(e.message));}
});
