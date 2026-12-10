import test from "node:test";
import assert from "node:assert/strict";
import {assessPneusCompactEvidence as assess} from "../lib/awin/pneus-compact-conversion-evidence.mjs";
const now=Date.parse("2026-12-10T12:00:00Z");
const fixture=()=>({now,manifest:{digest:"a".repeat(64),version:"gbp_v2",sealed:true,observed_at:new Date(now).toISOString()},row:{sku:"sku-1",payload:{merchant_product_id:"sku-1",merchant_id:"15236",title:"Synthetic tyre",price:"89.99",currency:"GBP",status:"review",metadata:{feed_id:"26513",release_approved:false,tyre_fitment_verified:false,source_image_rights_confirmed:false,source_description_rights_confirmed:false,source_currency_explicit:true,currency_source:"feed_column",listing_kind:"physical_product",availability:"in_stock",tracking_link_verified:true,verified_awin_deep_link:"https://www.awin1.com/pclick.php?m=15236&a=3135746&p=1"}}}});
test("exact evidence yields a private reference only",()=>{
 const x=fixture(),before=JSON.stringify(x);
 assert.deepEqual(assess(x),{digest:x.manifest.digest,version:"gbp_v2",sku:"sku-1",disposition:"private_candidate",reasons:[],publication_approved:false});
 assert.equal(JSON.stringify(x),before);
});
test("missing explicit currency remains held",()=>{
 const x=fixture();x.row.payload.metadata.source_currency_explicit=false;x.row.payload.metadata.currency_source="pneus_uk_programme_gbp_private_only";
 assert.ok(assess(x).reasons.includes("explicit_currency_evidence_required"));assert.equal(assess(x).disposition,"held");
});
test("stale future excluded and unknown availability evidence held",()=>{
 for(const t of [now-7200001,now+120001]){const x=fixture();x.manifest.observed_at=new Date(t).toISOString();assert.ok(assess(x).reasons.includes("fresh_observation_required"));}
 const x=fixture();x.row.payload.status="excluded";x.row.payload.metadata.availability=null;
 assert.deepEqual(assess(x).reasons,["source_excluded","availability_unconfirmed"]);
});
test("wrong merchant, duplicate parameters and unsafe URLs held",()=>{
 for(const link of ["https://awin1.com/pclick.php?m=12715&a=3135746&p=1","https://awin1.com/pclick.php?m=15236&m=12715&a=3135746&p=1","https://awin1.com/pclick.php?m=15236&a=3135746&p=1&p=2","https://awin1.com.evil.test/pclick.php?m=15236&a=3135746&p=1","http://awin1.com/pclick.php?m=15236&a=3135746&p=1"]){const x=fixture();x.row.payload.metadata.verified_awin_deep_link=link;assert.ok(assess(x).reasons.includes("tracking_link_unverified"));}
});
test("invalid identity and altered release flags fail closed",()=>{
 for(const mutate of [x=>x.row.payload.merchant_id="12715",x=>x.row.payload.metadata.release_approved=true,x=>x.manifest.sealed=false,x=>x.row.sku="wrong"]){const x=fixture();mutate(x);assert.throws(()=>assess(x),/invalid_pneus_conversion_evidence/);}
});
test("invalid unit price held",()=>{
 for(const price of [null,"0","-1","1.123","100001","NaN"]){const x=fixture();x.row.payload.price=price;assert.ok(assess(x).reasons.includes("invalid_unit_price"));}
});
