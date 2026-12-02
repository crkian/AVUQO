import test from "node:test";
import assert from "node:assert/strict";
import {toFreshVerifiedAwinRaw} from "../lib/awin/private-live-canonical-stage.ts";
import {prepareGeneralBatch} from "../lib/feed-imports/general-awin-large.ts";
const header=["merchant_id","merchant_product_id","product_name","search_price","currency","aw_deep_link","stock_status","data_feed_id"];
const row=(id,feed="123")=>[id,"SKU1","Synthetic item","12.00","GBP","https://www.awin1.com/pclick.php?m="+id+"&a=3135746&p=123","in_stock",feed];
test("new service programmes cannot enter ordinary physical-product staging",()=>{
 for(const id of ["126889","12213","30943","86971","104675","121428"]){
  const [r]=prepareGeneralBatch(id,"123",header,[row(id)]);
  assert.equal(r.status,"excluded");assert.equal(r.metadata.listing_kind,"service_or_contract");
 }
});
test("specialist tyre private normalization remains compatible but ordinary conversion rejects tyres",()=>{
 for(const id of ["12715","15236"]){const [r]=prepareGeneralBatch(id,"123",header,[row(id)]);assert.equal(r.status,"review");assert.equal(toFreshVerifiedAwinRaw(r,id,"123","a".repeat(64)),null);}
});
test("new retail identity can be privately parsed but does not inherit rights",()=>{
 const [r]=prepareGeneralBatch("131305","123",header,[row("131305")]);
 assert.equal(r.status,"review");assert.equal(r.metadata.source_image_rights_confirmed,false);assert.equal(r.metadata.permission_status,"unverified");
 assert.throws(()=>prepareGeneralBatch("131305","123",header,[row("131305","456")]),/Cross-feed/);
});
