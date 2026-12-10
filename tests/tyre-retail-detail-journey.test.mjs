import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {productUnitSubtotal,validTyreQuantity} from "../lib/tyres/verified-comparison.ts";
test("retail tyre quantity is bounded and subtotal is not a fitted quote",()=>{
 assert.equal(productUnitSubtotal(89.99,validTyreQuantity("2")),179.98);
 assert.equal(productUnitSubtotal(89.99,validTyreQuantity("4")),359.96);
 assert.equal(productUnitSubtotal(Infinity,1),null);
 const s=readFileSync("app/tyres/shop/[sku]/page.tsx","utf8");
 assert.ok(s.includes('quantity??"1"'));
 assert.ok(s.includes("Not a fitted or delivered quote"));
 assert.ok(s.includes('"/tyres/shop?"+sizeQuery'));
 assert.ok(s.includes('"/tyres/find?"+sizeQuery'));
});
