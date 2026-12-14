import {connection} from "next/server";
import {BROWSE_DEPARTMENTS} from "../../../lib/categories/browse-tree";
import {eligibleDepartmentPaths} from "../../../lib/products/department-indexing";
import {ordinaryShoppingPage} from "../../../lib/products/shopping-catalogue";
import {catalogueXml} from "../../../lib/products/catalogue-sitemap-shards";
import {getPublicCanonicalUrl} from "../../../lib/site/url";
import {departmentSitemapShards} from "../../../lib/products/department-sitemap-shards";
export async function GET(_request:Request,{params}:{params:Promise<{shard:string}>}){
 await connection();
 const {shard}=await params;
 const groups=departmentSitemapShards(BROWSE_DEPARTMENTS.map(d=>d.slug));
 const group=groups.find(g=>g.id===shard);
 if(!group)return new Response("Not found",{status:404});
 const paths=await eligibleDepartmentPaths(group.departments,department=>ordinaryShoppingPage({department}));
 return new Response(catalogueXml(paths.map(path=>getPublicCanonicalUrl()+path)),{headers:{"Content-Type":"application/xml; charset=utf-8","Cache-Control":"no-store"}});
}
