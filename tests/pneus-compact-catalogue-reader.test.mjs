import test from "node:test";
import assert from "node:assert/strict";
import {createPneusCompactCatalogueReader} from "../lib/awin/pneus-compact-catalogue-reader.mjs";

const digest="a".repeat(64);
const row=(sku)=>({sku,payload:{merchant_product_id:sku,merchant_id:"15236",currency:"GBP",status:"review",title:"Synthetic tyre",price:89.99,metadata:{feed_id:"26513",release_approved:false,tyre_fitment_verified:false,source_image_rights_confirmed:false,source_description_rights_confirmed:false}}});
const reader=(data,error=null)=>createPneusCompactCatalogueReader({rpc:async()=>({data,error})});

test("exact bounded pagination and RPC scope",async()=>{
 const pages=[[row("a"),row("b")],[row("c")],[]],calls=[];
 const read=createPneusCompactCatalogueReader({rpc:async(name,args)=>{calls.push([name,args]);return {data:pages.shift(),error:null};}});
 const first=await read({digest,limit:2});
 assert.deepEqual(first,{rows:[row("a"),row("b")],nextAfter:"b"});
 assert.deepEqual(await read({digest,after:first.nextAfter,limit:2}),{rows:[row("c")],nextAfter:null});
 assert.deepEqual(await read({digest,after:"c"}),{rows:[],nextAfter:null});
 assert.deepEqual(calls[1],["pneus_compact_private_read",{p_digest:digest,p_version:"gbp_v2",p_after:"b",p_limit:2}]);
});
test("invalid requests never reach database",async()=>{
 let calls=0;
 const read=createPneusCompactCatalogueReader({rpc:async()=>{calls++;}});
 for(const x of [{digest:"bad"},{version:"legacy"},{limit:0},{limit:251},{limit:1.5},{after:" a"},{after:"a".repeat(251)}])
  await assert.rejects(read({digest,...x}),/invalid_compact_reader_request/);
 assert.equal(calls,0);
});
test("malformed, duplicate, wrong scope and public-eligible rows rejected",async()=>{
 const variants=[null,[row("a"),row("a")],[{...row("a"),sku:"b"}],[{...row("a"),payload:{...row("a").payload,merchant_id:"other"}}]];
 for(const [key,value] of [["feed_id","other"],["release_approved",true],["tyre_fitment_verified",true],["source_image_rights_confirmed",true],["source_description_rights_confirmed",true]]){
  const r=row("a");r.payload.metadata[key]=value;variants.push([r]);
 }
 const eur=row("a");eur.payload.currency="EUR";variants.push([eur]);
 for(const data of variants)await assert.rejects(reader(data)({digest}),/invalid_compact_reader_(row|response)/);
 await assert.rejects(reader([row("a")])({digest,after:"a"}),/invalid_compact_reader_row/);
 await assert.rejects(reader([row("a"),row("b")])({digest,limit:1}),/invalid_compact_reader_response/);
});
test("excluded evidence remains private and transport errors are redacted",async()=>{
 const excluded=row("a");excluded.payload.status="excluded";excluded.payload.currency="";
 assert.deepEqual(await reader([excluded])({digest}),{rows:[excluded],nextAfter:null});
 await assert.rejects(reader(null,{message:"private provider detail"})({digest}),{message:"compact_reader_failed"});
});
