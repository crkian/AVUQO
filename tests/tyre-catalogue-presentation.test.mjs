import test from "node:test";
import assert from "node:assert/strict";
import {chooseProductTemplate} from "../lib/products/templates.ts";
import {tyreBrandSlug,resolveTyreBrand,tyreEvidence,tyreSizeHref,
 tyreSizeQuery,tyreCollections,tyreBrandNames} from "../lib/tyres/catalogue.ts";
import * as catalogue from "../lib/tyres/catalogue.ts";
test("normal tyre searches run only product reads; inventory discovery is opt-in",()=>{
 assert.equal(typeof catalogue.tyreShopReadPlan,"function");
 assert.deepEqual(catalogue.tyreShopReadPlan({w:null,p:null,r:null,valid:true}),{products:true,sizeFacets:false,brandFacets:false});
 assert.deepEqual(catalogue.tyreShopReadPlan({w:205,p:55,r:16,valid:true}),{products:true,sizeFacets:false,brandFacets:false});
 assert.deepEqual(catalogue.tyreShopReadPlan({w:null,p:null,r:null,valid:true},true),{products:true,sizeFacets:true,brandFacets:false});
 assert.deepEqual(catalogue.tyreShopReadPlan({w:205,p:55,r:16,valid:true},true),{products:true,sizeFacets:false,brandFacets:true});
 assert.deepEqual(catalogue.tyreShopReadPlan({w:205,p:null,r:null,valid:false}),{products:false,sizeFacets:false,brandFacets:false});
 assert.deepEqual(catalogue.tyreShopReadPlan({w:205,p:null,r:null,valid:false},true),{products:false,sizeFacets:false,brandFacets:false});
});
test("brand slugs are predictable, stable and cannot silently merge collisions",()=>{
 assert.equal(tyreBrandSlug("BF Goodrich"),"bf-goodrich");
 assert.equal(tyreBrandSlug("HANKOOK"),"hankook");
 assert.equal(resolveTyreBrand("hankook",["Continental","HANKOOK"]),"HANKOOK");
 assert.equal(resolveTyreBrand("hankook",["HANKOOK","Hankook"]),null);
 assert.equal(resolveTyreBrand("bad/slug",["HANKOOK"]),null);
 assert.equal(new Set(tyreBrandNames.map(tyreBrandSlug)).size,tyreBrandNames.length);
});
test("tyre category paths are unique and are editorial readiness gates, not live product classes",()=>{
 assert.equal(new Set(tyreCollections.map(c=>c.slug)).size,tyreCollections.length);
 assert.ok(tyreCollections.every(c=>c.readiness&&c.description));
});
test("historical size candidates are never represented as verified fitment",()=>{
 const result=tyreEvidence({tyre_size_candidate:{width_mm:235,aspect_ratio:35,rim_inches:19},
  load_index_candidate:"91",speed_rating_candidate:"Y",tyre_size_verified:false});
 assert.equal(result.size,"235/35 R19");
 assert.equal(result.load,"91");
 assert.equal(result.speed,"Y");
 assert.equal(result.source,"Tyres UK historical feed · unverified");
 assert.equal(tyreSizeHref(result),"/preview/tyres/sizes?width=235&profile=35&rim=19");
});
test("incomplete, invalid and contradictory sizing does not invent a fitment",()=>{
 assert.equal(tyreEvidence({tyre_size_candidate:{width_mm:900,aspect_ratio:35,rim_inches:19}}).size,null);
 assert.equal(tyreEvidence({tyre_size_candidate:{width_mm:235,aspect_ratio:35,rim_inches:19},tyre_size_conflict:true}).size,null);
 assert.equal(tyreEvidence({tyre_size_candidate:{width_mm:235,aspect_ratio:35}}).size,null);
 assert.equal(tyreEvidence({load_index_candidate:"91Y",speed_rating_candidate:"YY"}).load,null);
 assert.equal(tyreEvidence({load_index_candidate:"91Y",speed_rating_candidate:"YY"}).speed,null);
 assert.equal(tyreEvidence(null).size,null);
});
test("size finder accepts only bounded numeric dimensions",()=>{
 assert.equal(tyreSizeQuery("235",125,385),"235");
 assert.equal(tyreSizeQuery("035",125,385),"");
 assert.equal(tyreSizeQuery("120",125,385),"");
 assert.equal(tyreSizeQuery("235;drop table",125,385),"");
 assert.equal(tyreSizeQuery("19",10,26),"19");
});

test("only classified tyre products select tyre-specific public customer template",()=>{
 const classified={product_type:"tyres",canonical_title:"Example tyre"};
 const offer={published:{category:"Motoring > Tyres"}};
 const presentation=chooseProductTemplate(classified,[offer]);
 assert.equal(presentation.template,"tyres");
 assert.ok(presentation.practicalPoints.some(x=>/load\/speed/.test(x)));
 assert.equal(chooseProductTemplate({product_type:"automotive",canonical_title:"Vehicle service"},[{published:{category:"Car care"}}]).template,"motoring");
});

import {readFileSync} from "node:fs";
test("retailer tyre navigation retains inventory discovery and rejects malformed dimensions",()=>{
 const shop=readFileSync("app/tyres/shop/page.tsx","utf8");
 assert.ok(shop.includes("inventory=params.inventory"));
 assert.ok(shop.includes('name="inventory" value="1"'));
 assert.ok(shop.includes("Number.isFinite(Number(x.price))"));
 assert.equal(tyreSizeQuery("2e2",125,385),"");
 assert.equal(tyreSizeQuery("205.0",125,385),"");
 assert.equal(tyreSizeQuery(["205"],125,385),"");
 const guide=readFileSync("app/tyres/sizes/page.tsx","utf8");
 assert.ok(guide.includes(':"/tyres/shop"} className={styles.cta}'));
 const detail=readFileSync("app/tyres/shop/[sku]/page.tsx","utf8");
 assert.ok(detail.includes('href="/tyres/compare"'));
});
