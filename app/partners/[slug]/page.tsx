import Link from "next/link";
import {connection} from "next/server";
import {notFound} from "next/navigation";
import type {CSSProperties} from "react";
import type {Metadata} from "next";
import Header from "../../../components/layout/Header";
import Footer from "../../../components/layout/Footer";
import {createAdminClient} from "../../../lib/supabase/admin";
import {verifiedOffersForAdvertiser} from "../../../lib/products/public-catalog";
import {retailSubcategoryLinks} from "../../../lib/products/shopping-presentation";
import {ordinaryShoppingPage} from "../../../lib/products/shopping-catalogue";
import {partnerStudio} from "../../../lib/partners/studio-editorial";
import {publicPageMetadata,breadcrumbSchema,collectionSchema,jsonLd} from "../../../lib/site/seo";
import {PartnerStudioHero,PartnerStudioNavigation,PartnerStudioNotebook,PartnerStudioProducts,PartnerStudioInvitation,type StudioProduct} from "../../../components/partners/PartnerStudioExperience";
import {PARTNERS,partnerFor,activePartnerPromotions,isApprovedPartnerLink,partnerHref} from "../../../lib/partners/advertiser-directory";
import {departmentsForPartner,partnersForDepartment} from "../../../lib/partners/catalogue-taxonomy";
import styles from "../partners.module.css";
import {departmentBySlug} from "../../../lib/categories/browse-tree";
import PartnerQuoteJourney from "../../../components/partners/PartnerQuoteJourney";

type Props={params:Promise<{slug:string}>};
// Merchant-scoped prices are request-time evidence. Keep runtime reads out of prerender.
export const instant=false;
export function generateStaticParams(){return PARTNERS.map(({slug})=>({slug}));}
export async function generateMetadata({params}:Props):Promise<Metadata>{
 const partner=partnerFor((await params).slug);
 if(!partner)return {title:"Partner not found | AVUQO",robots:{index:false}};
 return publicPageMetadata({title:`${partner.name} | ${partnerStudio(partner.slug)?.edition??"Explore"}`,
  description:`${partnerStudio(partner.slug)?.lead??partner.description} ${partner.whatToCheck}`,
  path:`/partners/${partner.slug}`});
}
export default async function PartnerDetail({params}:Props){
 await connection();
 const slug=(await params).slug,partner=partnerFor(slug);
 if(!partner)notFound();
 const studio=partnerStudio(slug);
 if(!studio)notFound();
 const retailPartner=Boolean(partner.advertiserId&&(partner.kind==="retail"||partner.slug==="mozillion"));
 const [offers,ordinary]=await Promise.all([partner.advertiserId?verifiedOffersForAdvertiser(partner.advertiserId,35):Promise.resolve([]),retailPartner?ordinaryShoppingPage({merchant:partner.slug}):Promise.resolve(null)]);
 const ids=[...new Set(offers.map(o=>o.published.product_id).filter(Boolean))];
 // All supplier studios must remain useful and auditable even if a preview
 // environment omits privileged DB credentials or a feed is temporarily down.
 // Never render private products or substitute invented prices.
 let products:Array<{id:string;slug:string;description:string|null;brand:string|null}>=[];
 if(ids.length){
  try{
   const {data,error}=await createAdminClient().from("products")
    .select("id,slug,description,brand").in("id",ids).eq("status","active");
   if(!error&&data)products=data;
  }catch{/* Fail closed on products; keep the public editorial studio accessible. */}
 }
 const byId=new Map((products??[])
  .filter(p=>/^[a-z0-9][a-z0-9-]{2,159}$/.test(p.slug??""))
  .map(p=>[p.id,p]));
 const seenProducts=new Set<string>();
 const currentOffers=offers.filter(o=>{
  const id=o.published.product_id;
  if(!byId.has(id)||seenProducts.has(id))return false;
  seenProducts.add(id);return true;
 });
 // Source admission still requires source-rights, exact-identity and owner-release;
 // the new photographic studio uses ONLY verifiedOffersForAdvertiser results.
 const studioProducts:StudioProduct[]=currentOffers.map(o=>{
  const p=byId.get(o.published.product_id)!;
  return {id:o.offer.id,slug:p.slug,title:o.published.title,
   brand:p.brand??null,description:p.description??null,
   imageUrl:o.published.image_url,price:Number(o.offer.price),
   observedAt:o.offer.last_seen_at,merchant:o.published.merchant};
 });
 // Independently admitted ordinary shopping offers belong to the same studio, not to deal scoring.
 const existingOffers=new Set(studioProducts.map(p=>p.id));
 for(const item of ordinary?.offers??[]){
  if(existingOffers.has(item.offerId)||seenProducts.has(item.productId))continue;
  existingOffers.add(item.offerId);seenProducts.add(item.productId);
  studioProducts.push({id:item.offerId,slug:item.slug,title:item.title,brand:item.brand,description:null,imageUrl:item.gallery[0]??null,price:item.price,observedAt:item.observedAt,merchant:item.merchantName,detailHref:"/shop/offer/"+item.offerId});
 }
 const promotions=activePartnerPromotions(new Date(),partner.slug);
 const theme={"--accent":partner.accent,"--deep":partner.deep,"--glow":partner.glow} as CSSProperties;
 const namedLinks=partner.links.filter(isApprovedPartnerLink);
 const categories=departmentsForPartner(partner.slug);
 const subcategories=retailSubcategoryLinks(ordinary?.offers??[]);
 const stockedDepartments=[...new Set((ordinary?.offers??[]).map(o=>o.department))].flatMap(key=>{const d=departmentBySlug(key);return d?[d]:[];});
 const related=categories.length?partnersForDepartment(categories[0].slug).filter(p=>p.slug!==partner.slug).slice(0,5):[];
 return <><Header/>
  <main className={styles.page} style={theme}>
   <script type="application/ld+json" dangerouslySetInnerHTML={{__html:jsonLd(collectionSchema(partner.name+" on AVUQO","/partners/"+partner.slug,studio.lead))}}/>
   <script type="application/ld+json" dangerouslySetInnerHTML={{__html:jsonLd(breadcrumbSchema([{name:"Home",path:"/"},{name:"Retailers",path:"/partners"},{name:partner.name,path:"/partners/"+partner.slug}]))}}/>
   <PartnerStudioHero partner={partner} studio={studio} products={studioProducts} links={namedLinks}/>
   <PartnerStudioNavigation partner={partner} products={studioProducts}/>
   <PartnerStudioNotebook partner={partner} studio={studio} products={studioProducts}/>
   <PartnerStudioProducts partner={partner} studio={studio} products={studioProducts}/>
   {(partner.kind==="retail"||partner.slug==="mozillion")&&partner.advertiserId&&<div className={styles.shell}><Link href={"/shop/retail?merchant="+encodeURIComponent(partner.slug)}>Browse current ordinary shopping listings from {partner.name}</Link></div>}
   <div className={styles.shell+" "+styles.main}>
    {stockedDepartments.length>0&&<section className={styles.section} aria-label="Shop current retailer departments"><h2>Shop this retailer by department</h2><p className={styles.sectionIntro}>Departments represented by eligible ordinary offers on this studio page.</p><div className={styles.relatedStores}>{stockedDepartments.map(d=><Link key={d.slug} className={styles.relatedStore} href={"/shop/retail?"+new URLSearchParams({merchant:partner.slug,department:d.slug}).toString()}><strong>{d.name}</strong><span aria-hidden="true">›</span></Link>)}</div></section>}
    <PartnerQuoteJourney partner={partner}/>
    <div className={styles.twoCols}>
     <section className={styles.section}>
      <p className={styles.kicker}>03 / THE NEXT STOP</p>
      <h2>{namedLinks.length?"Go straight to the source.":"Keep exploring the edit."}</h2>
      <p className={styles.sectionIntro}>{namedLinks.length?
       "These are documented merchant destinations. A direct retailer link may not earn AVUQO commission; only the explicitly supplied tracking links are marked as tracked.":
       "This approved advertiser does not yet have a verified outbound destination or an AVUQO public product offer. The category journeys remain available without inventing a price."}</p>
      <div className={styles.linkGrid}>
       {namedLinks.slice(0,9).map(l=><a key={l.label+l.href} className={styles.linkCard} href={l.href} target="_blank" rel={l.kind==="approved_awin"?"sponsored noopener noreferrer":"noopener noreferrer"}>
        <span className={styles.tag}>{l.kind==="approved_awin"?"AVUQO tracked affiliate":"Retailer website"}</span>
        <strong>{l.label}</strong>
        <span>{l.kind==="approved_awin"?"Awin link supplied for AVUQO; final terms at retailer":"Continue to the provider for live price, stock and conditions"}</span>
       </a>)}
       {!namedLinks.length&&<Link href={partner.categoryHref} className={styles.linkCard}><strong>Explore {partner.categoryLabel}</strong><span>Browse independent guides and eligible sources</span></Link>}
      </div>
     </section>
     <aside className={styles.side}><p className={styles.kicker}>The AVUQO check</p>
      <h2>Before you decide</h2><p className={styles.sectionIntro}>{partner.whatToCheck}</p>
      <ul>{partner.topics.map(t=><li key={t}>{t}</li>)}</ul>
      <p className={styles.fine}>AVUQO does not infer live prices, eligibility or stock from affiliate acceptance. Each retailer is responsible for its final quotation and checkout.</p>
     </aside>
    </div>
    {promotions.length>0&&<section className={styles.section} aria-labelledby="partner-promotions">
     <p className={styles.kicker}>Merchant announcements</p><h2 id="partner-promotions">Offers and codes shared by this partner</h2>
     <p className={styles.sectionIntro}>These are promotions from the advertiser&apos;s dated materials, not independently verified AVUQO historical price reductions.</p>
     <div className={styles.promoGrid}>{promotions.map(p=><article key={p.id} className={styles.promo}>
      <h3>{p.title}</h3><p>{p.detail}</p>
      {p.code&&<div className={styles.strip}><span>Voucher code</span><code>{p.code}</code></div>}
      <a href={p.href} target="_blank" rel="sponsored noopener noreferrer">{p.cta} ↗</a>
      <small className={styles.fine}>{p.source}. Always check exclusions, availability and final prices.</small>
     </article>)}</div>
    </section>}
    {subcategories.length>0&&<section className={styles.section} aria-label="Search retailer product types"><h2>Explore retailer product types</h2><p className={styles.sectionIntro}>Product types represented by eligible offers on this studio page.</p><div className={styles.relatedStores}>{subcategories.map(s=><Link key={s.department+":"+s.label} className={styles.relatedStore} href={"/shop/retail?"+new URLSearchParams({merchant:partner.slug,department:s.department,subcategory:s.label}).toString()}><strong>{s.label}</strong><span aria-hidden="true">›</span></Link>)}</div></section>}
    <section className={styles.section} aria-labelledby="partner-department-navigation">
     <p className={styles.kicker}>Part of the wider AVUQO retail park</p><h2 id="partner-department-navigation">Shop the same category your way.</h2>
     <p className={styles.sectionIntro}>Browse the original AVUQO departments, explore other participating retailers, or start with an independently checked product. A shared category is not an assertion that shops sell identical items.</p>
     <div className={styles.relatedStores}>
      {categories.map(d=><Link className={styles.relatedStore} key={d.slug} href={"/categories/"+d.slug+"/products"}>
       <span aria-hidden="true">▤</span><strong>{d.name} products &amp; guides</strong><span aria-hidden="true">›</span>
      </Link>)}
      {related.map(p=><Link className={styles.relatedStore} href={partnerHref(p)} key={p.slug} style={{"--glow":p.glow} as CSSProperties}>
       <span aria-hidden="true">{p.symbol}</span><strong>{p.name}</strong><span aria-hidden="true">›</span>
      </Link>)}
      <Link className={styles.relatedStore} href="/catalogue"><span aria-hidden="true">◇</span><strong>Everything on AVUQO</strong><span aria-hidden="true">›</span></Link>
     </div>
    </section>
    <section className={styles.notice}>
     <strong>Independent comparison first.</strong> AVUQO may earn commission through some retailer links at no extra cost to you. An advertiser&apos;s own quote is not automatically the cheapest market price. Shop-by-price comparisons require the identical product or booking details across multiple valid sources. <Link href="/affiliate-disclosure">How affiliate links work</Link> · <Link href="/trust">How AVUQO verifies offers</Link> · <Link href="/partners">All partners</Link>
    </section>
   </div>
   <PartnerStudioInvitation partner={partner}/>
  </main><Footer/></>;
}
