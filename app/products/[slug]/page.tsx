import {Suspense} from "react";
import {connection} from "next/server";
import Link from "next/link";
import type {Metadata} from "next";
import {notFound} from "next/navigation";
import {ArrowLeft,ArrowRight,CheckCircle2,Clock3,ShieldCheck} from "lucide-react";
import Header from "../../../components/layout/Header";
import Footer from "../../../components/layout/Footer";
import AddToCollectionButton from "../../../components/collections/AddToCollectionButton";
import ProductGallery from "../../../components/products/ProductGallery";
import RelatedProductSuggestions from "../../../components/products/RelatedProductSuggestions";
import RetailerSales from "../../../components/promotions/RetailerSales";
import {eligibleDepartmentProduct} from "../../../lib/products/department-showrooms";
import ResearchProductDetails from "../../../components/products/ResearchProductDetails";
import {researchGuideBySlug} from "../../../lib/products/research-guides";
import OrdinaryProductDetails from "../../../components/products/OrdinaryProductDetails";
import {ordinaryProductBySlug} from "../../../lib/products/shopping-release-reader";
import {verifiedProduct,verifiedProductIndex} from "../../../lib/products/public-catalog";
import {publicPageMetadata,verifiedProductSchema,jsonLd} from "../../../lib/site/seo";
import {compareEligibleOffers} from "../../../lib/products/comparison-evidence";
import {studioForVerifiedMerchant,partnerHref} from "../../../lib/partners/advertiser-directory";
import {chooseProductTemplate,validatedSpecificationEntries} from "../../../lib/products/templates";
import styles from "./page.module.css";
// A real 404 must be determined before streamed HTML. This route intentionally
// blocks on authorised source evidence rather than prerendering a soft 404.
export const instant = false;
type Props={params:Promise<{slug:string}>};
const gbp=(n:number)=>new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP"}).format(n);
const approvedTyreSpecKeys=new Set(["tyre_width_mm","tyre_profile","tyre_rim_inches","load_index",
 "speed_rating","season","run_flat","xl","wet_grip","noise_db","fuel_efficiency"]);
export async function generateMetadata({params}:Props):Promise<Metadata>{
 await connection();
 const {slug}=await params;const record=await verifiedProduct(slug);
 if(!record){
  const guide=researchGuideBySlug(slug);
  if(!guide){
   const ordinary=await ordinaryProductBySlug(slug);
   if(!ordinary)return {title:"Product unavailable",robots:{index:false,follow:false}};
   const path="/products/"+ordinary.slug;
   const description=("Compare current UK retailer prices for "+ordinary.title+". Check product details, availability and retailer terms.").slice(0,165);
   const meta=publicPageMetadata({title:ordinary.title.slice(0,120),description,path});
   const image=ordinary.gallery[0];
   return {...meta,openGraph:{...meta.openGraph,...(image?{images:[{url:image,alt:ordinary.title}]}:{})},twitter:{card:image?"summary_large_image":"summary",title:ordinary.title.slice(0,120),description,...(image?{images:[image]}:{})}};
  }
  return {title:guide.title+" | Research guide",description:guide.teaser,
   alternates:{canonical:"/products/"+slug},robots:{index:false,follow:true}};
 }
 return publicPageMetadata({title:record.product.canonical_title,description:`Understand price and seller evidence for ${record.product.canonical_title} on AVUQO. Check each current retailer offer.`,path:`/products/${slug}`});
}
type ApprovedProductEntry=NonNullable<Awaited<ReturnType<typeof verifiedProduct>>>;
function ProductDetails({entry,guide}:{
 entry:ApprovedProductEntry|null;guide:ReturnType<typeof researchGuideBySlug>;
}){
 if(!entry){
  if(!guide)notFound();
  return <ResearchProductDetails guide={guide}/>;
 }
 const {product}=entry;
 const comparison=compareEligibleOffers(entry.offers);
 const offers=comparison.ordered;
 const best=offers[0];
 const presentation=chooseProductTemplate(product,offers);
 const {department}=presentation;
 const candidateSpecs=validatedSpecificationEntries(product.specifications,presentation.specPriority);
 const specRecord=product.specifications&&typeof product.specifications==="object"&&!Array.isArray(product.specifications)
  ?product.specifications as Record<string,unknown>:{};
 // Approved offers are necessary but not sufficient to validate safety-critical tyre specifications.
 // Keep unverified technical fields off customer pages until an explicit specification evidence gate passes.
 const specs=presentation.template==="tyres"
  ?specRecord.tyre_specs_verified===true
   ?candidateSpecs.filter(([key])=>approvedTyreSpecKeys.has(key.toLowerCase().replaceAll(" ","_")))
   :[]
  :candidateSpecs;
 const photo=offers.find(({published})=>published.image_url)?.published.image_url;
 const gallery=[...new Map(
   [photo,...(product.image_gallery??[]).map(image=>image.url)]
     .filter((url):url is string=>typeof url==="string"&&url.startsWith("https://"))
     .map(url=>[url,url] as const)
  ).values()].slice(0,24);
 const structuredProduct=presentation.template==="tyres"?null:verifiedProductSchema({
  slug:product.slug,name:product.canonical_title,description:product.description,brand:product.brand,
  image:photo??null,offers:offers.map(o=>({merchant:o.published.merchant,price:Number(o.offer.price),currency:o.offer.currency}))
 });
 return <div className={`${styles.productPage} ${styles[presentation.template]??""}`} data-department-theme={presentation.template==="general"?department?.theme:undefined}>
 {structuredProduct&&<script type="application/ld+json" dangerouslySetInnerHTML={{__html:jsonLd(structuredProduct)}}/>}
 <section className={styles.hero}><div className="shell"><Link className={styles.back} href="/products"><ArrowLeft size={17}/> All products</Link><div className={`${styles.heroGrid} ${presentation.imageShape==="wide"?styles.wideImage:presentation.imageShape==="portrait"?styles.portraitImage:""}`}>
 <div className={styles.art}><div className={styles.productVisual}><ProductGallery images={gallery} title={product.canonical_title}/></div></div>
 <div className={styles.copy}><p className={styles.kicker}>{presentation.eyebrow}</p><h1>{product.canonical_title}</h1>{(product.brand||product.model)&&<p className={styles.variant}>{product.brand&&<span>{product.brand}</span>}{product.model&&<span>{product.model}</span>}</p>}
 <p className={styles.intro}>{product.description||"Compare eligible retailer offers and understand what the price evidence can, and cannot, show."}</p>
 <div className={styles.topPrice}><span>{presentation.template==="tyres"?"Verified tyre offer · fitment still required":comparison.heading}</span><strong>{gbp(Number(comparison.basis==="verified_total"?best.offer.total_price:best.offer.price))}</strong><small>From {best.published.merchant}. {comparison.detail} {presentation.template==="tyres"
 ?"Confirm approved vehicle fitment, load and speed rating, current stock and the full fitted or delivered total directly with the retailer."
 :"Check current price, delivery, stock and terms before buying."}</small></div>
 <div className={styles.heroActions}><Link className={styles.action} href="#retailers">{comparison.sellers>1?"Compare eligible retailers":"See verified retailer"} <ArrowRight size={18}/></Link><Link className={styles.action} href={"/shop?q="+encodeURIComponent(product.brand??product.canonical_title.split(" ")[0])}>Explore more shops <ArrowRight size={18}/></Link><AddToCollectionButton kind="wishlist" productId={product.id} productSlug={product.slug} offerId={best.offer.id}/></div><p className={styles.assurance}><ShieldCheck size={17}/> Verified-source display only. Independent of affiliate payout.</p></div>
 </div></div></section>

 <section className={`shell ${styles.section}`} id="retailers"><div className={styles.heading}><p className={styles.kicker}>Worth comparing</p><h2>{comparison.sellers>1?"Eligible retailer prices for this exact product.":"Currently verified retailer offer."}</h2><p>{comparison.detail} Only eligible, recently checked offers appear; the retailer is responsible for the final checkout price.</p></div>
 <div className={styles.offerList}>{offers.map(x=>{const studio=studioForVerifiedMerchant(x.published.merchant);return <article key={x.offer.id} className={styles.offerCard}><div><h3>{x.published.merchant}</h3>{studio&&<Link href={partnerHref(studio)} className={styles.studioLink}>Explore the {studio.name} AVUQO studio <ArrowRight size={14}/></Link>}<p>Last checked {new Date(x.offer.last_seen_at!).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})} · {x.offer.stock_status==="in_stock"?"Availability reported": "Confirm availability with retailer"}</p></div><div className={styles.offerPrice}><strong>{gbp(Number(comparison.basis==="verified_total"?x.offer.total_price:x.offer.price))}</strong><span>{comparison.basis==="verified_total"?"Verified offer total":"Item price; delivery may be extra"}</span></div><AddToCollectionButton kind="basket" productId={product.id} productSlug={product.slug} offerId={x.offer.id}/><Link href={`/go/${x.offer.id}`} className={styles.retailer}>Visit retailer <ArrowRight size={16}/></Link></article>})}</div>
 </section>

 {department&&presentation.template!=="general"&&<section className={`shell ${styles.departmentSpotlight}`} aria-label="Department-specific buying guidance">
  <div><p className={styles.kicker}>{department.name}</p>
   <h2>{department.focus}</h2><p>{department.intro}</p>
   <Link href={"/categories/"+department.slug+"/products"}>Explore {department.name} <ArrowRight size={16}/></Link></div>
  <ul>{department.checklist.map(point=><li key={point}><CheckCircle2 size={18}/>{point}</li>)}</ul>
 </section>}
 <section className={`shell ${styles.templateSection}`} aria-label="Product-specific guidance">
  <div className={styles.templateHeading}><h2>{presentation.sectionHeading}</h2><p>{presentation.sectionIntro}</p>{department&&presentation.template==="general"&&<Link href={"/categories/"+department.slug+"/products"}>Explore {department.name} <ArrowRight size={16}/></Link>}</div>
  <div className={styles.templateGrid} data-single-panel={department&&presentation.template==="general"&&!specs.length?true:undefined}>
   {presentation.template==="tech"&&specs.length>0?<div className={styles.highlightSpecs}><p className={styles.kicker}>At a glance</p><h3>Technical details</h3><dl>{specs.slice(0,5).map(([key,val])=><div key={key}><dt>{key.replaceAll("_"," ")}</dt><dd>{val}</dd></div>)}</dl></div>:
    presentation.template==="grocery"&&specs.length>0?<div className={styles.highlightSpecs}><p className={styles.kicker}>Pack check</p><h3>What&apos;s in the basket?</h3><dl>{specs.slice(0,5).map(([key,val])=><div key={key}><dt>{key.replaceAll("_"," ")}</dt><dd>{val}</dd></div>)}</dl></div>:
    presentation.template==="travel"?<div className={styles.travelPanel}><p className={styles.kicker}>Travel changes with the dates</p><h3>Check the trip, not just the price.</h3><p>Availability and inclusion details need to match the exact dates and travellers before you book.</p><Link href="/travel">Explore travel guidance <ArrowRight size={17}/></Link></div>:
    presentation.template==="beauty"?<div className={styles.carePanel}><p className={styles.kicker}>The finer details</p><h3>Ingredients and suitability matter.</h3><p>Use the retailer&apos;s complete product label and care advice, especially when formulations or sizes vary.</p></div>:
    presentation.template==="home"?<div className={styles.homePanel}><p className={styles.kicker}>Made for your space</p><h3>Measure twice, choose once.</h3><p>Fit, care, delivery and everyday use often matter longer than a temporary price reduction.</p></div>:
    presentation.template==="tyres"?<div className={styles.motorPanel}><p className={styles.kicker}>Fitment comes first</p><h3>The exact tyre matters.</h3><p>Check your vehicle&apos;s approved size, load and speed requirements. A product name or a supplier feed is never a fitment guarantee. Confirm any extra fitting or disposal charges.</p><Link href="/tyres">Explore tyre buying guidance <ArrowRight size={17}/></Link></div>:
    presentation.template==="motoring"?<div className={styles.motorPanel}><p className={styles.kicker}>Ownership matters</p><h3>Plan the full running cost.</h3><p>Fuel, charging, maintenance and insurance are separate from the purchase price.</p><Link href="/motoring">Explore motoring <ArrowRight size={17}/></Link></div>:
    presentation.template==="fashion"?<div className={styles.fashionPanel}><p className={styles.kicker}>Find your fit</p><h3>Wear it your way.</h3><p>Colour, fit, material and care details deserve space alongside the price.</p></div>:
    presentation.template==="gifts"?<div className={styles.giftsPanel}><p className={styles.kicker}>Make it meaningful</p><h3>Who are you choosing for?</h3><p>Think about the person, the occasion and whether the product can arrive when needed.</p></div>:
    presentation.template==="pets"?<div className={styles.petsPanel}><p className={styles.kicker}>The little family members</p><h3>Fit their needs first.</h3><p>Choose by species, age, size and the specific instructions supplied for the product.</p></div>:
    department&&specs.length>0?<div className={styles.highlightSpecs}><h3>{presentation.groupHeading}</h3><dl>{specs.slice(0,5).map(([key,val])=><div key={key}><dt>{key.replaceAll("_"," ")}</dt><dd>{val}</dd></div>)}</dl></div>:
    department?null:<div className={styles.generalPanel}><p className={styles.kicker}>Take a closer look</p><h3>What comes with it?</h3><p>Confirm the exact variant, included accessories and the retailer&apos;s terms before buying.</p></div>}
   <div className={styles.checkList}><h3>{presentation.practicalTitle}</h3><ul>{presentation.practicalPoints.map(point=><li key={point}><CheckCircle2 size={19}/><span>{point}</span></li>)}</ul></div>
  </div>
 </section>
 <section className={styles.infoBand}><div className={`shell ${styles.infoGrid}`}><article><ShieldCheck size={27}/><h3>Evidence before claims</h3><p>Merchant eligibility and source permissions are checked before an offer is displayed.</p></article><article><Clock3 size={27}/><h3>Freshness matters</h3><p>Stale and expired offers are excluded from this product comparison.</p></article><article><CheckCircle2 size={27}/><h3>Independent ordering</h3><p>Offers are ordered by verified item price unless every full cost is established. Affiliate commission does not affect the order.</p></article></div></section>
 {specs.length>0&&<section className={`shell ${styles.section}`}><div className={styles.heading}><p className={styles.kicker}>The details</p><h2>{presentation.groupHeading}</h2></div><dl className={styles.specs}>{specs.map(([k,v])=><div key={k}><dt>{k.replaceAll("_"," ")}</dt><dd>{String(v)}</dd></div>)}</dl></section>}
 <section className={`shell ${styles.disclaimer}`}><strong>How this page works</strong><p>Product matching, stock, prices and delivery information are based on the specific eligible source records shown. We do not guarantee availability or the checkout price. Compare the exact variant and merchant terms. Some eligible outbound links may earn AVUQO commission without affecting the ranking. <Link href="/affiliate-disclosure">Affiliate disclosure</Link> · <Link href="/editorial-policy">Editorial policy</Link>.</p></section>
 </div>;
}
export default async function Page({params}:Props){
 // Reject draft/unapproved and unknown product identities before streaming HTML.
 // A streamed not-found component can incorrectly return HTTP 200.
 await connection();
 const {slug}=await params;
 const entry=await verifiedProduct(slug);
 const guide=entry?undefined:researchGuideBySlug(slug);
 if(!entry&&!guide){
  const ordinary=await ordinaryProductBySlug(slug);
  if(!ordinary)notFound();
  return <main><Header/><OrdinaryProductDetails item={ordinary}/><Footer/></main>;
 }
 const relatedPool=entry?await verifiedProductIndex(60):[];
 const alternatives=relatedPool.filter(item=>item.product.id!==entry?.product.id);
 const category=entry?.offers[0]?.published.category.trim().toLowerCase();
 const similar=category?alternatives.filter(item=>item.offers.some(offer=>offer.published.category.trim().toLowerCase()===category)).slice(0,4):[];
 const similarIds=new Set(similar.map(item=>item.product.id));
 const discover=alternatives.filter(item=>!similarIds.has(item.product.id)).slice(0,4);
 return <main><Header/><Suspense fallback={<div className="shell section">Checking product evidence…</div>}><ProductDetails entry={entry} guide={guide}/></Suspense>{entry&&eligibleDepartmentProduct({slug:"pets"},entry)&&<Suspense fallback={null}><RetailerSales category="pets" placement="category"/></Suspense>}{entry&&<RelatedProductSuggestions similar={similar} discover={discover}/>}<Footer/></main>;
}
