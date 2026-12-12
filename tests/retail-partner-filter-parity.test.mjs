import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {RETAIL_SHOP_PARTNERS,studioForVerifiedMerchant} from "../lib/partners/advertiser-directory.ts";
test("ordinary retail directory excludes specialist services and preserves handset retailer",()=>{
 const slugs=RETAIL_SHOP_PARTNERS.map(p=>p.slug);
 for(const slug of ["mozillion","rit-concept","lush-lobster","craft-buddy"])assert.ok(slugs.includes(slug));
 for(const slug of ["tyres-uk","tyres-pneus-online","holiday-extras","lyca-mobile"])assert.ok(!slugs.includes(slug));
 assert.equal(studioForVerifiedMerchant("Rit Concept")?.slug,"rit-concept");
 assert.equal(studioForVerifiedMerchant("Lush Lobster Affiliate Program (UK)")?.slug,"lush-lobster");
});
test("invalid retailer filters never silently broaden a catalogue query",()=>{
 const reader=readFileSync("lib/products/shopping-catalogue.ts","utf8");
 const page=readFileSync("app/shop/retail/page.tsx","utf8");
 assert.ok(reader.includes("RETAIL_SHOP_PARTNERS.find"));
 assert.ok(reader.indexOf("if(invalidMerchant)return")<reader.indexOf("const offset="));
 assert.ok(page.includes("RETAIL_SHOP_PARTNERS.map"));
});
