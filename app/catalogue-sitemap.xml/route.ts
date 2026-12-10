import {connection} from "next/server";
import sitemap from "../products/sitemap";
import {catalogueXml} from "../../lib/products/catalogue-sitemap-shards";
// Explicit XML endpoint avoids relying on metadata route discovery.
export async function GET(){
 await connection();
 const entries=await sitemap();
 const xml=catalogueXml(entries.map(entry=>entry.url));
 return new Response(xml,{headers:{"Content-Type":"application/xml; charset=utf-8","Cache-Control":"no-store"}});
}
