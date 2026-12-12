import test from "node:test";
import assert from "node:assert/strict";
import {normalizePilotAwinFeed} from "../lib/awin/pilot-feed-normalizer.ts";
import {toFreshVerifiedAwinRaw} from "../lib/awin/private-live-canonical-stage.ts";
const header=["advertiser_id","id","title","price","availability","aw_deep_link"];
const link="https://www.awin1.com/pclick.php?m=131305&a=3135746&p=sku";
test("Rit Concept exact Google feed validates advertiser binding",()=>{
 const row=["131305","SKU","Synthetic automatic cat feeder","12.00 GBP","in stock",link];
 assert.deepEqual(normalizePilotAwinFeed("131305","F5200",header,[row]).rows,[row]);
 assert.throws(()=>normalizePilotAwinFeed("131305","F5200",header,[["999999",...row.slice(1)]]),/google_retail_advertiser_mismatch/);
});
test("Rit Concept canonical candidate needs exact pair, explicit GBP and classification",()=>{
 const digest="a".repeat(64);
 const base={id:"id",import_id:"import",merchant_product_id:"SKU",title:"Automatic cat feeder",price:"12.00",currency:"GBP",category:"Pet care",brand:null,image_url:null,status:"review",metadata:{feed_id:"F5200",live_feed_digest:digest,live_feed_verified_at:new Date().toISOString(),live_feed_verification:"exact_authenticated_feed_digest_rechecked",verified_awin_deep_link:link,tracking_link_verified:true,availability:"in_stock",listing_kind:"physical_product",source_currency_explicit:true,currency_source:"feed_column"}};
 assert.equal(toFreshVerifiedAwinRaw(base,"131305","F5200",digest)?.merchantName,"Rit Concept");
 assert.equal(toFreshVerifiedAwinRaw({...base,metadata:{...base.metadata,source_currency_explicit:false}},"131305","F5200",digest),null);
 assert.equal(toFreshVerifiedAwinRaw({...base,metadata:{...base.metadata,feed_id:"F9999"}},"131305","F9999",digest),null);
 assert.equal(toFreshVerifiedAwinRaw({...base,title:"Unknown SKU",category:null},"131305","F5200",digest),null);
});
