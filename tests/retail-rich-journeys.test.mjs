import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const detail=readFileSync("components/products/OrdinaryProductDetails.tsx","utf8");
const catalogue=readFileSync("lib/products/shopping-catalogue.ts","utf8");
const shelf=readFileSync("app/shop/retail/page.tsx","utf8");
test("admitted item only uses exact rights-cleared supplier content",()=>{assert.match(detail,/readExactRetailContent\(item\)/);assert.match(detail,/content\.description/);assert.match(detail,/content\.specifications/);assert.match(detail,/href="#supplier-description"/)});
test("dated promotions belong to exact studio and do not change price",()=>{assert.match(detail,/activePartnerPromotions\(new Date\(\),studio\.slug\)/);assert.match(detail,/p\.startsAt&&p\.endsAt/);assert.match(detail,/not a verified reduction/);assert.match(detail,/money\(item\.price\)/)});
test("retail shelf preserves admission and provides retailer and category journeys",()=>{assert.match(shelf,/ordinaryShoppingPage/);assert.doesNotMatch(shelf,/if\(!data\.enabled\)redirect/);assert.match(shelf,/!data\.enabled&&<div role="status"/);assert.match(shelf,/href=\{href\(data\.page\)\}>Try again/);assert.match(catalogue,/const empty=\{enabled:false,offers:\[\]/);assert.match(catalogue,/catch\{return empty;\}/);assert.match(shelf,/href="\/partners"/);assert.match(shelf,/href="\/categories"/);assert.match(shelf,/offer\.gallery\[0\]/);assert.match(shelf,/offer\.stock/)});

import "./partner-shelf-layout.test.mjs";

test("canonical ordinary products have indexable individual metadata and supplier offer duplicates remain canonicalised",()=>{
 const product=readFileSync("app/products/[slug]/page.tsx","utf8");
 const offer=readFileSync("app/shop/offer/[offerId]/page.tsx","utf8");
 const sitemap=readFileSync("app/products/sitemap.ts","utf8");
 assert.match(product,/publicPageMetadata\(\{title:ordinary.title.slice/);
 assert.match(product,/ordinary.gallery\[0\]/);
 assert.match(offer,/path:"\/products\/"\+offer.slug,index:false/);
 assert.match(shelf,/href=\{"\/shop\/offer\/"\+offer.offerId\}/);
 assert.match(offer,/readShoppingReleases\(\[offerId\]\)/);
 assert.match(offer,/if\(!offer\)notFound\(\)/);
 assert.match(sitemap,/ordinaryShoppingPage\(\{merchant:p.slug\}\)/);
 assert.match(sitemap,/new Set/);
 assert.match(sitemap,/page.enabled/);
});

test("legacy sitemap redirects to explicit XML catalogue discovery",()=>{
 const config=readFileSync("next.config.ts","utf8");
 const route=readFileSync("app/catalogue-sitemap.xml/route.ts","utf8");
 const robots=readFileSync("app/robots.ts","utf8");
 assert.match(config,/source:"\/products\/sitemap.xml",destination:"\/catalogue-sitemap.xml",permanent:true/);
 assert.match(route,/application\/xml/);
 assert.match(route,/await sitemap\(\)/);
 assert.match(robots,/\/catalogue-sitemap.xml/);
});
test("tyre product reads are independent of bounded facet loading",()=>{
 const tyre=readFileSync("app/tyres/shop/page.tsx","utf8");
 assert.match(tyre,/const \[facets,brands\]=await Promise.all/);
 assert.match(tyre,/const pending=plan.products\?products/);
 assert.match(tyre,/<TyreFilters params=\{params\} pending=\{pending\}/);
 assert.match(tyre,/<TyreResults params=\{params\} pending=\{pending\}/);
 assert.match(tyre,/entries.flatMap\(t=>t.brand/);
 assert.match(tyre,/brandFacets\(params.w,params.p,params.r\)/);
 assert.match(tyre,/AbortSignal.timeout\(5000\)/);
 assert.match(tyre,/AbortSignal.timeout\(8000\)/);
 assert.match(tyre,/validAffiliate\(x.affiliate_url\)/);
 assert.match(tyre,/No unverified prices are shown/);
});
