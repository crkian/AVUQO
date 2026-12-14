import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {awinCanonicalLimit,awinRecheckLimit} from "../lib/awin/recheck-budget.ts";
import {toFreshVerifiedAwinRaw} from "../lib/awin/private-live-canonical-stage.ts";

const checked=new Date().toISOString(), digest="a".repeat(64);
const link="https://www.awin1.com/pclick.php?m=77952&a=3135746&p=real-product";
const base={id:"row",import_id:"private-run",merchant_product_id:"SKU-001",
 title:"Synthetic Petlibro Smart Feeder",price:"149.99",currency:"GBP",
 brand:"Petlibro",category:"Pet care",status:"review",
 metadata:{feed_id:"103580",tracking_link_verified:true,
  live_feed_digest:digest,live_feed_verified_at:checked,
  live_feed_verification:"exact_authenticated_feed_digest_rechecked",
  verified_awin_deep_link:link,availability:"in_stock",
  listing_kind:"physical_product",currency_source:"petlibro_uk_programme_gbp",
  source_currency_explicit:false,gtin:"6976166720714"}};
test("fresh exact rechecked private Awin row becomes a raw canonical held candidate",()=>{
 const r=toFreshVerifiedAwinRaw(base,"77952","103580",digest);
 assert.ok(r);
 assert.equal(r.price,149.99);
 assert.equal(r.currency,"GBP");
 assert.equal(r.category,"pets");
 assert.equal(r.raw.catalogue_classification.status,"classified");
 assert.equal(r.merchantExternalId,"77952");
 assert.equal(r.sourceRecordId,"77952:SKU-001");
 assert.equal(r.gtin,"6976166720714");
 assert.equal(r.imageUrl,null);
 assert.equal(r.affiliateUrl,link);
});
test("no acceptance of stale snapshots, feed cross-binding, wrong publisher or unverified stock",()=>{
 const fail=[
  [base,"77952","103581",digest],
  [base,"77952","103580","b".repeat(64)],
  [{...base,currency:"USD"},"77952","103580",digest],
  [{...base,price:"0"},"77952","103580",digest],
  [{...base,status:"excluded"},"77952","103580",digest],
  [{...base,metadata:{...base.metadata,availability:"unknown"}},"77952","103580",digest],
  [{...base,metadata:{...base.metadata,verified_awin_deep_link:link.replace("m=77952","m=496")}},"77952","103580",digest],
  [{...base,metadata:{...base.metadata,live_feed_verified_at:"2026-11-01T10:00:00Z"}},"77952","103580",digest],
  [{...base,metadata:{...base.metadata,live_feed_verification:"private_import"}},"77952","103580",digest],
  [base,"12715","103580",digest],
 ];
 for(const [row,advertiser,feed,hash] of fail)
  assert.equal(toFreshVerifiedAwinRaw(row,advertiser,feed,hash),null);
});
test("bridge uses the one existing scoring pipeline and cannot auto-publish first products",()=>{
 const stage=readFileSync("lib/awin/private-live-canonical-stage.ts","utf8");
 const worker=readFileSync("app/api/internal/awin-auto-import/route.ts","utf8");
 const pipeline=readFileSync("lib/pipeline/run.ts","utf8");
 assert.match(stage,/runDealIntelligencePipeline\(db/);
 assert.match(stage,/awinPrivateStaging:privateMode/);
 assert.match(stage,/const privateMode=source\.status==="paused"&&source\.sync_enabled===false/);
 assert.match(stage,/sourceIngestionFailures\(source/);
 assert.match(stage,/awinCanonicalLimit\(input\.limit\)/);
 assert.equal(awinCanonicalLimit(undefined),20);
 assert.equal(awinCanonicalLimit(500),50);
 assert.equal(awinRecheckLimit(undefined),20);
 assert.equal(awinRecheckLimit("51"),20);
 // Every canonical batch must be bound to the digest that an authenticated
 // Awin download just verified, regardless of historical created_at order.
 assert.match(stage,/\.contains\("metadata",\{live_feed_digest:input\.digest,feed_id:input\.feed,live_feed_verification:"exact_authenticated_feed_digest_rechecked"\}\)/);
 assert.match(stage,/if\(!privateMode&&!activeMode\)/);
 assert.match(worker,/attestUnchangedLiveRows/);
 assert.match(worker,/\.is\("reviewed_at",null\)\.eq\("currency","GBP"\)/);
 assert.match(worker,/\.order\("metadata->>live_feed_verified_at",\{ascending:true,nullsFirst:true\}\)/);
 assert.match(worker,/const windowSize=300;/);
 assert.match(worker,/const maxPages=4;/);
 assert.match(worker,/for\(let page=0;page<maxPages;page\+\+\)/);
 assert.match(worker,/\.order\("merchant_product_id",\{ascending:true\}\)\.order\("id",\{ascending:true\}\)/);
 assert.match(worker,/\.range\(page\*windowSize,\(page\+1\)\*windowSize-1\)/);
 assert.match(worker,/if\(seenIds\.has\(old\.id\)\)continue/);
 assert.match(worker,/if\(verifiedSkus\.length>=budget\)break/);
 assert.match(worker,/awinRecheckLimit\(process\.env\.AWIN_PRIVATE_RECHECK_LIMIT\)/);
 assert.match(worker,/merchantProductIds:verifiedSkus/);
 assert.match(worker,/stageLiveAwinCanonicalCandidates/);
 assert.match(worker,/no_publication:true/);
 assert.match(pipeline,/privateOnly\?false:controls\.dealPublishing/);
 assert.match(pipeline,/status: privateOnly\?"draft":"active"/);
 assert.match(pipeline,/source\.status!=="paused"/);
 assert.doesNotMatch(stage,/record_awin_owner_release|\.from\("awin_offer_release_reviews"\)/);
});

test("retail classification is product specific and ambiguous evidence is reviewable",async()=>{
 const {classifyRetailProduct}=await import("../lib/categories/retail-classification.ts");
 const {normalizeOffer}=await import("../lib/pipeline/normalize.ts");
 for(const [title,department] of [["Automatic cat feeder","pets"],["Crystal Art kit","crafts"],["Construction toys","toys-games"],["Chocolate hamper","gifts"],["SIM-free smartphone","tech"],["Cordless drill","diy-building"],["Garden mower","garden-outdoors"],["Safety footwear","diy-building"],["Cotton T-shirt","fashion"]]){
  assert.equal(classifyRetailProduct({title}).department,department);
  const raw=toFreshVerifiedAwinRaw({...base,title,category:null},"77952","103580",digest);
  assert.ok(raw);
  assert.equal(normalizeOffer(raw).categorySlug,department);
 }
 assert.equal(classifyRetailProduct({category:"Garden furniture"}).status,"needs_review");
 assert.equal(classifyRetailProduct({title:"Unknown SKU"}).status,"needs_review");
 assert.equal(classifyRetailProduct({category:"Pet care",title:"Smartphone"}).department,"pets");
 assert.equal(toFreshVerifiedAwinRaw(base,"12715","103580",digest),null);
});

test("Tooled Up PPE title overrides broad supplier clothing category without granting release",()=>{
 const row={...base,title:"Milwaukee Cut Level 1 Fully Dipped Gloves",category:"Men's Clothing",metadata:{...base.metadata,feed_id:"89987",verified_awin_deep_link:link.replace("m=77952","m=496")}};
 const raw=toFreshVerifiedAwinRaw(row,"496","89987",digest);
 assert.ok(raw);assert.equal(raw.category,"diy-building");assert.equal(raw.raw.catalogue_classification.subcategory,"Protective equipment");
 assert.equal(toFreshVerifiedAwinRaw({...row,currency:"USD"},"496","89987",digest),null);
});
