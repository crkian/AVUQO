import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("comparison uses tyre-specific index and independently resolves requested approved variants",()=>{
 const s=readFileSync("app/tyres/compare/page.tsx","utf8");
 assert.ok(s.includes("verifiedTyreProductIndex(null)"));
 assert.ok(s.includes("slugs.map(slug=>verifiedProduct(slug))"));
 assert.ok(s.includes("eligibleTyreProducts([...new Map"));
 assert.ok(!s.includes("verifiedProductIndex(120)"));
});
test("technical finder offers the same dimension range as tyre shopping",()=>{
 const s=readFileSync("app/tyres/find/page.tsx","utf8");
 for(const x of ["widths=range(125,385)","profiles=range(20,95)","rims=range(10,26)"])assert.ok(s.includes(x));
});
