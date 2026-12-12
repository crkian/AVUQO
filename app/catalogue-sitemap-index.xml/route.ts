import {getPublicCanonicalUrl} from '../../lib/site/url';
import {PARTNERS} from '../../lib/partners/advertiser-directory';
import {catalogueXml} from '../../lib/products/catalogue-sitemap-shards';
export function GET(){
 const base=getPublicCanonicalUrl();
 const retailers=PARTNERS.filter(p=>p.advertiserId&&(p.kind==='retail'||p.slug==='mozillion'));
 return new Response(catalogueXml([base+'/catalogue-sitemap.xml',...retailers.map(p=>base+'/catalogue-sitemaps/'+p.slug)],'sitemapindex'),{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store'}});
}
