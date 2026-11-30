import {connection} from 'next/server';
import {getPublicCanonicalUrl} from '../../../lib/site/url';
import {PARTNERS} from '../../../lib/partners/advertiser-directory';
import {ordinaryShoppingPage} from '../../../lib/products/shopping-catalogue';
import {catalogueXml,collectCatalogueShard} from '../../../lib/products/catalogue-sitemap-shards';
export async function GET(_req:Request,{params}:{params:Promise<{merchant:string}>}){
 await connection();
 const {merchant}=await params;
 if(!PARTNERS.some(p=>p.slug===merchant&&p.advertiserId&&(p.kind==='retail'||p.slug==='mozillion')))return new Response('Not found',{status:404});
 const slugs=await collectCatalogueShard(merchant,(slug,page)=>ordinaryShoppingPage({merchant:slug,page:String(page)}));
 return new Response(catalogueXml(slugs.map(slug=>getPublicCanonicalUrl()+'/products/'+slug)),{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store'}});
}
