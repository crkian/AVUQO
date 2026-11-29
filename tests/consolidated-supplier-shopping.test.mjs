import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as showroom from "../lib/products/department-showrooms.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("retailer comparisons use exact canonical identity and independent admission",()=>{const s=read("lib/products/shopping-release-reader.ts").split("export async function ordinaryOffersForProduct")[1];assert.match(s,/eq\("product_id",productId\)/);assert.match(s,/readShoppingReleases/);assert.match(s,/r.productId===productId/);});
test("department shopping samples require explicit classification",()=>{const s=read("app/categories/[department]/products/page.tsx");assert.match(s,/o.department===department/);assert.match(s,/ordinaryShoppingPage/);});
test("department comparison status never hides available ordinary shopping or mistakes an outage for empty inventory",()=>{
 assert.equal(typeof showroom.departmentComparisonState,"function");
 assert.equal(showroom.departmentComparisonState(2,18,true),"comparison");
 assert.equal(showroom.departmentComparisonState(0,18,true),"ordinary");
 assert.equal(showroom.departmentComparisonState(0,0,false),"unavailable");
 assert.equal(showroom.departmentComparisonState(0,0,true),"no_preview");
});
test("handover candidate is not declared live",()=>{const h=JSON.parse(read("docs/AVUQO_ACTIVE_HANDOVER.json"));assert.equal(h.consolidated_supplier_shopping_candidate_20261125.status,"unpublished_pending_tests");});
