import {connection} from "next/server";
import sitemap from "../products/sitemap";
// Explicit XML endpoint avoids relying on metadata route discovery.
export async function GET(){
 await connection();
 const entries=await sitemap();
 const escape=(value:string)=>value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
 const xml='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+entries.map(entry=>"<url><loc>"+escape(entry.url)+"</loc></url>").join("")+"</urlset>";
 return new Response(xml,{headers:{"Content-Type":"application/xml; charset=utf-8","Cache-Control":"no-store"}});
}
