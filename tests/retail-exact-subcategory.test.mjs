import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("exact subcategory predicate precedes pagination and retains approval gates",()=>{
 const sql=readFileSync("docs/sql/shopping_catalogue_subcategory_candidate.sql","utf8");
 assert.ok(sql.indexOf("->>'subcategory'=p_subcategory")<sql.indexOf("order by case"));
 for(const gate of ["r.status='approved'","shopping_publishing","global_emergency_stop","r.reviewed_price=o.price","to service_role"])assert.ok(sql.includes(gate));
 const app=readFileSync("lib/products/shopping-catalogue.ts","utf8");
 assert.ok(app.includes("shopping_catalogue_subcategory_page_ids"));
 assert.ok(app.includes("item.subcategory===subcategory"));
});

import {retailSubcategories,knownRetailSubcategory} from "../lib/categories/retail-classification.ts";
test("department vocabulary is exact, distinct and available without page stock",()=>{
 const options=retailSubcategories("home");
 assert.ok(options.includes("Furniture"));
 assert.equal(options.length,new Set(options).size);
 assert.equal(knownRetailSubcategory("tech","Furniture"),"");
 assert.deepEqual(retailSubcategories("unknown"),[]);
 const page=readFileSync("app/shop/retail/page.tsx","utf8");
 const filters=readFileSync("app/shop/retail/DepartmentFilters.tsx","utf8");
 assert.ok(page.includes("initialSubcategory={data.subcategory}"));
 assert.ok(filters.includes('name="subcategory" value={selection.subcategory}'));
 assert.ok(filters.includes('setSelection({department:e.target.value,subcategory:""})'));
 assert.ok(page.includes("subcategory:data.subcategory"));
});

test("unknown department never silently expands to the all-retailer catalogue",()=>{
 const app=readFileSync("lib/products/shopping-catalogue.ts","utf8");
 assert.match(app,/const invalidDepartment=typeof rawDepartment==="string"&&rawDepartment.length>0&&!department/);
 assert.ok(app.indexOf("if(invalidDepartment)return")<app.indexOf('db.rpc("shopping_catalogue_subcategory_page_ids"'));
 const page=readFileSync("app/shop/retail/page.tsx","utf8");
 assert.match(page,/initialDepartment=\{data.department\}/);
 const filters=readFileSync("app/shop/retail/DepartmentFilters.tsx","utf8");
 assert.match(filters,/Unavailable department filter/);
 assert.match(filters,/value=\{selection.department\}/);
 const shelf=readFileSync("components/shopping/ShoppingDepartmentShelf.tsx","utf8");
 for(const slug of ["home","toys-games"])assert.ok(shelf.includes('/shop/retail?department='+slug));
});

test("department landing exposes known product types even without current first-page stock",()=>{
 const s=readFileSync("app/categories/[department]/products/page.tsx","utf8");
 assert.match(s,/const productTypes=retailSubcategories\(department\)/);
 assert.match(s,/productTypes\.map\(label=>/);
 assert.match(s,/new URLSearchParams\(\{department,subcategory:label\}\)/);
 assert.match(s,/may have no currently verified offers/);
 assert.match(s,/representedTypes\.has\(label\)/);
});
