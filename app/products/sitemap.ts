import type {MetadataRoute} from "next";
import {connection} from "next/server";
import {getPublicCanonicalUrl} from "../../lib/site/url";
import {verifiedProductIndex} from "../../lib/products/public-catalog";
import {ordinaryShoppingPage} from "../../lib/products/shopping-catalogue";
import {BROWSE_DEPARTMENTS} from "../../lib/categories/browse-tree";
import {eligibleDepartmentPaths} from "../../lib/products/department-indexing";
import {PARTNERS} from "../../lib/partners/advertiser-directory";

/** Bounded discovery through existing publication readers only.
 * Sample every retail supplier separately to avoid dominant-retailer starvation.
 * A complete sharded index remains a separate scale acceptance requirement. */
export default async function sitemap():Promise<MetadataRoute.Sitemap>{
 await connection();
 const base=getPublicCanonicalUrl();
 const records=await verifiedProductIndex(60);
 const slugs=new Set(records.filter(({offers})=>offers.length>0).map(({product})=>product.slug));
 const retailers=PARTNERS.filter(p=>p.advertiserId&&(p.kind==="retail"||p.slug==="mozillion"));
 for(let i=0;i<retailers.length;i+=3){
  const pages=await Promise.all(retailers.slice(i,i+3).map(p=>ordinaryShoppingPage({merchant:p.slug})));
  for(const page of pages)if(page.enabled)for(const item of page.offers)slugs.add(item.slug);
 }
 const departmentPaths=await eligibleDepartmentPaths(BROWSE_DEPARTMENTS.map(d=>d.slug),department=>ordinaryShoppingPage({department}));
 const products:MetadataRoute.Sitemap=[...slugs].filter(slug=>/^[a-z0-9][a-z0-9-]{2,159}$/.test(slug)).map(slug=>({
  url:base+"/products/"+slug,changeFrequency:"daily",priority:0.7
 }));
 return [...products,...departmentPaths.map(path=>({url:base+path,changeFrequency:"daily" as const,priority:0.6}))];
}
