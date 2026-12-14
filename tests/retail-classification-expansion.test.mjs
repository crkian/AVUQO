import test from "node:test";
import assert from "node:assert/strict";
import {classifyRetailProduct} from "../lib/categories/retail-classification.ts";
import {departmentBySlug} from "../lib/categories/browse-tree.ts";
import {readFileSync} from "node:fs";
test("specific ordinary retail evidence maps to existing departments",()=>{
 for(const [title,department] of [["Oak sideboard","home"],["Washing machine","home"],["Digital camera","tech"],["Crochet hooks","crafts"],["Cat tree","pets"],["Tennis racket","sports-fitness"],["Desk organiser","office-stationery"],["Handbag","fashion"],["Hair dryer","beauty"],["Baby monitor","baby-nursery"],["Electric toothbrush","health-wellbeing"]]){
 const r=classifyRetailProduct({title});assert.equal(r.department,department,title);assert.ok(departmentBySlug(department));assert.equal(r.status,"classified");
 }
 assert.equal(classifyRetailProduct({title:"Garden furniture"}).status,"needs_review");
 assert.equal(classifyRetailProduct({title:"Unknown SKU"}).status,"needs_review");
 assert.equal(classifyRetailProduct({category:"Pet care",title:"Smartphone"}).department,"pets");
});
test("retailer department links use admitted offers and canonical shopping routes",()=>{
 const studio=readFileSync("app/partners/[slug]/page.tsx","utf8");
 assert.ok(studio.includes("ordinary?.offers??[]).map(o=>o.department)"));
 assert.ok(studio.includes("merchant:partner.slug,department:d.slug"));
 const department=readFileSync("app/categories/[department]/products/page.tsx","utf8");
 assert.ok(department.includes('href={"/products/"+o.slug}'));
});

test("additional specific retail families classify without overriding ambiguity",()=>{
 for(const [title,department] of [["OLED TV","tech"],["Gaming controller","tech"],["Silver earrings","fashion"],["Garden hose","garden-outdoors"],["Baby sleepsuit","baby-nursery"]]){
  const r=classifyRetailProduct({title});assert.equal(r.department,department,title);assert.equal(r.status,"classified");
 }
 assert.equal(classifyRetailProduct({title:"Garden furniture"}).status,"needs_review");
});
test("retail shelf shortcuts use admitted page departments and retain filters",()=>{
 const shelf=readFileSync("app/shop/retail/page.tsx","utf8");
 assert.ok(shelf.includes("data.offers.map(o=>o.department)"));
 assert.ok(shelf.includes('merchant:data.merchant,department:slug,sort:data.sort,page:"1"'));
 assert.ok(shelf.includes('href="/shop/retail">Clear filters'));
});

test("specific fashion garments retain existing vocabulary and ambiguity review",()=>{
 for(const title of ["Blue jeans","Midi dress","Pleated skirts","Cotton T-shirt","Zip hoodie","Wool cardigan","Silk blouse"]){
  const result=classifyRetailProduct({title});assert.equal(result.department,"fashion",title);assert.equal(result.subcategory,"Clothing & footwear",title);
 }
 assert.equal(classifyRetailProduct({title:"Dog food and T-shirt"}).status,"needs_review");
 assert.equal(classifyRetailProduct({category:"Pet care",title:"Cotton T-shirt"}).department,"pets");
});

test("explicit PPE maps to protective equipment without overriding unrelated evidence",()=>{
 for(const title of ["Safety boots","Safety trainers","Cut Level 1 Fully Dipped Gloves","High visibility jackets"]){const r=classifyRetailProduct({title});assert.equal(r.department,"diy-building",title);assert.equal(r.subcategory,"Protective equipment");}
 assert.equal(classifyRetailProduct({title:"Safety boots and dog food"}).status,"needs_review");
 assert.equal(classifyRetailProduct({title:"Cotton T-shirt"}).department,"fashion");
});
