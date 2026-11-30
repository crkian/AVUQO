import test from "node:test";
import assert from "node:assert/strict";
import {DEFAULT_NAVIGATION,isValidNavigation} from "../lib/content/navigation.ts";
import {departmentJourneys} from "../lib/marketplace/journeys.ts";
import {departmentBySlug} from "../lib/categories/browse-tree.ts";
import * as discovery from "../lib/marketplace/journeys.ts";
import {existsSync,readdirSync} from "node:fs";
test("customer menus expose live shopping destinations, without outside links",()=>{
 assert.equal(isValidNavigation(DEFAULT_NAVIGATION),true);
 const urls=DEFAULT_NAVIGATION.groups.flatMap(g=>g.links.map(l=>l.href));
 assert.ok(urls.includes("/tools"));
 assert.ok(urls.includes("/tyres/shop"));
 for(const url of urls)assert.match(url,/^\/[a-z0-9/-]+$/);
});
test("discovery finds products, pages, retailers and exact tyre-size destinations",()=>{
 assert.equal(typeof discovery.findDestinations,"function");
 for(const [query,href] of [["washing machine","/categories/home/products"],["tyres","/tyres/shop"],["petlibro","/partners/petlibro"],["mobile phones","/mobile"],["ebay","/partners/ebay-uk"]])assert.ok(discovery.findDestinations(query).some(d=>d.href===href),query);
 assert.equal(discovery.findDestinations("205/55 R16")[0].href,"/tyres/shop?width=205&profile=55&rim=16");
 assert.deepEqual(discovery.findDestinations("zzzzz-not-a-real-search"),[]);
 assert.equal(discovery.filterDepartments("").length,25);
 assert.ok(discovery.filterDepartments("washing machine").some(d=>d.slug==="home"));
});
test("every ordinary static public page is reachable and all 25 department product paths are unique",()=>{
 assert.equal(discovery.DEPARTMENT_SHOP_LINKS.length,25);
 assert.equal(new Set(discovery.DEPARTMENT_SHOP_LINKS.map(d=>d.href)).size,25);
 const covered=new Set(discovery.SITE_DESTINATIONS.map(d=>d.href));
 for(const file of readdirSync(new URL("../app/",import.meta.url),{recursive:true})){
  if(!file.endsWith("page.tsx")||file.includes("[")||file.startsWith("control-centre/")||file.startsWith("preview/"))continue;
  const route="/"+file.replace(/(?:\/)?page\.tsx$/,"");
  if(!["/","/forgot-password","/reset-password","/unauthorized"].includes(route))assert.ok(covered.has(route),route);
 }
 for(const row of discovery.SITE_DESTINATIONS){const path=row.href;assert.ok(existsSync(new URL("../app"+path+"/page.tsx",import.meta.url))||path.startsWith("/categories/")||path.startsWith("/partners/"),path);}
});
test("breadcrumbs connect real customer paths without leaking private navigation or duplicating native trails",()=>{
 assert.deepEqual(discovery.locationTrail("/tyres/find").map(c=>c.href),["/","/tyres","/tyres/find"]);
 assert.deepEqual(discovery.locationTrail("/products/sample").map(c=>c.href),["/","/products","/products/sample"]);
 assert.deepEqual(discovery.locationTrail("/categories/tech/products"),[]);
 assert.deepEqual(discovery.locationTrail("/control-centre/development-register"),[]);
 assert.deepEqual(discovery.locationTrail("/unknown"),[]);
});
test("department Shop journeys use real specialist retailer shelves",()=>{
 for(const [department,expected] of [
  ["diy-building","/tools"],["garden-outdoors","/tools"],["motoring","/tyres/shop"],
  ["tech","/categories/tech/products"]
 ]){
  const row=departmentBySlug(department);
  assert.ok(row);
  assert.equal(departmentJourneys(row).shop,expected);
 }
});
