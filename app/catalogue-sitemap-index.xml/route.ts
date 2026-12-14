import {getPublicCanonicalUrl} from '../../lib/site/url';
import {PARTNERS} from '../../lib/partners/advertiser-directory';
import {catalogueXml} from '../../lib/products/catalogue-sitemap-shards';
import {BROWSE_DEPARTMENTS} from '../../lib/categories/browse-tree';
import {departmentSitemapShards} from '../../lib/products/department-sitemap-shards';
export function GET(){
 const base=getPublicCanonicalUrl();
 const retailers=PARTNERS.filter(p=>p.advertiserId&&(p.kind==='retail'||p.slug==='mozillion'));
 const departments=departmentSitemapShards(BROWSE_DEPARTMENTS.map(d=>d.slug));
 return new Response(catalogueXml([base+'/catalogue-sitemap.xml',...retailers.map(p=>base+'/catalogue-sitemaps/'+p.slug),...departments.map(g=>base+'/department-sitemaps/'+g.id)],'sitemapindex'),{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store'}});
}
