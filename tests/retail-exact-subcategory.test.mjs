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
