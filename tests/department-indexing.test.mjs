import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {departmentIndexable,eligibleDepartmentPaths} from "../lib/products/department-indexing.ts";
import {departmentSitemapShards} from "../lib/products/department-sitemap-shards.ts";
const shelf=(department,enabled=true)=>({enabled,offers:[{department,productId:"id"}]});
test("only exact admitted populated department shelves are indexable",()=>{
 assert.equal(departmentIndexable("gifts",shelf("gifts")),true);
 assert.equal(departmentIndexable("gifts",shelf("fashion")),false);
 assert.equal(departmentIndexable("gifts",shelf("gifts",false)),false);
 assert.equal(departmentIndexable("gifts",{enabled:true,offers:[]}),false);
 assert.equal(departmentIndexable("gifts",null),false);
 assert.equal(departmentIndexable("",shelf("")),false);
 assert.equal(departmentIndexable("gifts",{enabled:true,offers:[{department:"gifts",productId:""}]}),false);
});
test("sitemap omits empty, unavailable, mismatched and rejected reads",async()=>{
 const paths=await eligibleDepartmentPaths(["gifts","fashion","pets","music","home","gifts"],async d=>{
  if(d==="music")throw Error("unavailable");
  if(d==="fashion")return shelf("pets");
  if(d==="pets")return {enabled:true,offers:[]};
  if(d==="home")return shelf(d,false);
  return shelf(d);
 });
 assert.deepEqual(paths,["/categories/gifts/products"]);
});
test("metadata and sitemap use shared admission policy; offer aliases stay excluded",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 assert.match(read("app/categories/[department]/products/page.tsx"),/departmentIndexable\(/);
 assert.doesNotMatch(read("app/products/sitemap.ts"),/eligibleDepartmentPaths\(/);
 assert.match(read("app/department-sitemaps/[shard]/route.ts"),/eligibleDepartmentPaths\(/);
 assert.match(read("app/catalogue-sitemap-index.xml/route.ts"),/departmentSitemapShards\(/);
 assert.match(read("app/shop/offer/[offerId]/page.tsx"),/index:false/);
});

test("department shards are bounded, deterministic and cover every distinct department",()=>{
 const slugs=Array.from({length:25},(_,i)=>"d"+i);
 const groups=departmentSitemapShards([...slugs,"d0"]);
 assert.equal(groups.length,9);
 assert.ok(groups.every(g=>g.departments.length<=3));
 assert.deepEqual(groups.flatMap(g=>g.departments),[...slugs].sort());
 assert.deepEqual(groups,departmentSitemapShards([...slugs].reverse()));
});
