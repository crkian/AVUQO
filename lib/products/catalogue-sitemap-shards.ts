type PageResult={enabled:boolean;hasNext:boolean;offers:readonly {slug:string}[]};
/** A bounded shard reuses the ordinary shopping admission reader; no private feed rows. */
export async function collectCatalogueShard(merchant:string,read:(merchant:string,page:number)=>Promise<PageResult>,firstPage=1,lastPage=4):Promise<string[]>{
 const slugs=new Set<string>();
 if(!Number.isSafeInteger(firstPage)||!Number.isSafeInteger(lastPage)||firstPage<1||lastPage<firstPage||lastPage-firstPage>3||lastPage>1000)return [];
 for(let page=firstPage;page<=lastPage;page++){
  const result=await read(merchant,page);
  if(!result.enabled)break;
  for(const offer of result.offers)if(/^[a-z0-9][a-z0-9-]{2,159}$/.test(offer.slug))slugs.add(offer.slug);
  if(!result.hasNext)break;
 }
 return [...slugs];
}
export const xmlEscape=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export function catalogueXml(urls:readonly string[],kind:'urlset'|'sitemapindex'='urlset'){
 const child=kind==='urlset'?'url':'sitemap';
 return '<?xml version="1.0" encoding="UTF-8"?>\n<'+kind+' xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(url=>`<${child}><loc>${xmlEscape(url)}</loc></${child}>`).join('')+'</'+kind+'>';
}
