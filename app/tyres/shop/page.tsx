import {connection} from "next/server";
import {Suspense} from "react";
import type {Metadata} from "next";
import Link from "next/link";
import Header from "../../../components/layout/Header";
import Footer from "../../../components/layout/Footer";
import {createAdminClient} from "../../../lib/supabase/admin";
import styles from "./page.module.css";
import SizeSelectors from "./SizeSelectors";
import {tyreShopReadPlan,tyreSizeQuery} from "../../../lib/tyres/catalogue";

export const instant=false;
export const metadata:Metadata={
 title:"Shop tyres by size | Verified UK retailer prices | AVUQO",
 description:"Browse exact supplier tyre SKUs and current GBP unit prices. Size and final vehicle fitment must be independently confirmed.",
 alternates:{canonical:"/tyres/shop"}
};
type Filters={width?:string;profile?:string;rim?:string;page?:string;brand?:string;sort?:string;inventory?:string};
type Tyre={sku:string;title:string;brand:string|null;price:number|string;
 image_url:string;affiliate_url:string;images:unknown;width:number|null;
 profile:number|null;rim:number|null;supplier_category:string|null;observed_at:string};
type SizeFacet={width:number;profile:number;rim:number;listing_count:number|string};
const range=(start:number,end:number)=>Array.from({length:end-start+1},(_,i)=>i+start);
const bounds={width:range(125,385),profile:range(20,95),rim:range(10,26)};
async function sizeFacets():Promise<SizeFacet[]>{
 try{
  const {data,error}=await createAdminClient().rpc("get_verified_tyres_uk_size_facets").abortSignal(AbortSignal.timeout(5000));
  return error||!Array.isArray(data)?[]:(data as SizeFacet[]).filter(f=>bounds.width.includes(f.width)&&bounds.profile.includes(f.profile)&&bounds.rim.includes(f.rim)&&Number(f.listing_count)>0);
 }catch{return [];}
}
async function brandFacets(w:number|null,p:number|null,r:number|null):Promise<string[]>{
 try{
  const {data,error}=await createAdminClient().rpc("get_verified_tyres_uk_brand_facets",{p_width:w,p_profile:p,p_rim:r}).abortSignal(AbortSignal.timeout(5000));
  return error||!Array.isArray(data)?[]:data.filter(x=>typeof x.brand==="string"&&x.brand.length>0&&x.brand.length<=80&&Number(x.listing_count)>0).map(x=>x.brand as string);
 }catch{return [];}
}
const money=(n:number)=>new Intl.NumberFormat("en-GB",{currency:"GBP",style:"currency"}).format(n);
const validImage=(s:unknown):s is string=>typeof s==="string"&&s.length<2049&&
 /^https:\/\/(static[.]tyres[.]net|images2[.]productserve[.]com)\//.test(s);
const validAffiliate=(s:unknown):s is string=>{
 if(typeof s!=="string"||s.length>2400)return false;
 try{
  const u=new URL(s);
  return u.protocol==="https:"&&["awin1.com","www.awin1.com"].includes(u.hostname)&&
   ((u.pathname==="/pclick.php"&&u.searchParams.get("m")==="12715"&&
    u.searchParams.get("a")==="3135746"&&!!u.searchParams.get("p"))||
   (u.pathname==="/cread.php"&&u.searchParams.get("awinmid")==="12715"&&
    u.searchParams.get("awinaffid")==="3135746"));
 }catch{return false;}
};
function queryParams(q:Filters){
 const w=Number(tyreSizeQuery(q.width,125,385))||null;
 const p=Number(tyreSizeQuery(q.profile,20,95))||null;
 const r=Number(tyreSizeQuery(q.rim,10,26))||null;
 const sizeSpecified=Boolean(q.width||q.profile||q.rim);
 const valid=!sizeSpecified||Boolean(w&&p&&r);
 const rawPage=Number(q.page??"1");
 const page=Number.isSafeInteger(rawPage)&&rawPage>=1&&rawPage<=2000?rawPage:1;
 const brand=typeof q.brand==="string"?q.brand.trim().slice(0,80):"";
 const sort=q.sort==="price-low"||q.sort==="price-high"?q.sort:"name";
 return {w,p,r,page,valid,brand,sort,inventory:q.inventory==="1"};
}
async function products(w:number|null,p:number|null,r:number|null,page:number,brand:string,sort:string):Promise<{entries:Tyre[];available:boolean;hasNext:boolean}>{
 try{
  const {data,error}=await createAdminClient().rpc("get_verified_tyres_uk_shop_filtered",{
   p_width:w,p_profile:p,p_rim:r,p_limit:49,p_offset:(page-1)*48,p_brand:brand,p_sort:sort
  }).abortSignal(AbortSignal.timeout(8000));
  if(error||!Array.isArray(data))return {entries:[],available:false,hasNext:false};
  return {entries:data.slice(0,48).filter((x:Tyre)=>typeof x.sku==="string"&&x.sku.length>0&&
   Number.isFinite(Number(x.price))&&Number(x.price)>0&&validImage(x.image_url)&&validAffiliate(x.affiliate_url)),available:true,hasNext:data.length>48};
 }catch{return {entries:[],available:false,hasNext:false};}
}
type Params=ReturnType<typeof queryParams>;
function tyreHref(params:Params,n:number,inventory=params.inventory){
  const sp=new URLSearchParams();
  if(params.w&&params.p&&params.r){
   sp.set("width",String(params.w));sp.set("profile",String(params.p));sp.set("rim",String(params.r));
  }
  if(params.brand)sp.set("brand",params.brand);
  sp.set("sort",params.sort);
  sp.set("page",String(n));if(inventory)sp.set("inventory","1");return "/tyres/shop?"+sp.toString();
}
type ProductResult=Awaited<ReturnType<typeof products>>;
async function ManufacturerSuggestions({pending,brands}:{pending:Promise<ProductResult>;brands:string[]}){
 const {entries}=await pending;
 const available=[...new Set([...brands,...entries.flatMap(t=>t.brand&&t.brand.length<=80?[t.brand]:[])])].sort();
 return <datalist id="verified-tyre-brands">{available.map(brand=><option key={brand} value={brand}/>)}</datalist>;
}
function TyreFilters({params,pending,facets=[],brands=[]}:{params:Params;pending:Promise<ProductResult>;facets?:SizeFacet[];brands?:string[]}){
 return <>
   <p className={styles.count}>Enter or change the exact dimensions to find matching tyre prices.</p>
   <form method="get" action="/tyres/shop" className={styles.filters}>
    {params.inventory&&<input type="hidden" name="inventory" value="1"/>}
    <SizeSelectors key={JSON.stringify([params.w,params.p,params.r])} facets={facets.map(({width,profile,rim})=>({width,profile,rim}))} initial={{width:params.w,profile:params.p,rim:params.r}}/>
    <label>Manufacturer<input name="brand" type="search" list="verified-tyre-brands" defaultValue={params.brand} placeholder="Type any manufacturer" maxLength={80}/><Suspense fallback={null}><ManufacturerSuggestions pending={pending} brands={brands}/></Suspense></label>
    <label>Sort by<select name="sort" defaultValue={params.sort}><option value="name">Product name</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option></select></label>
    <button type="submit">Find tyres</button>
    <Link href="/tyres/shop">All available sizes</Link>
   </form>
   {params.valid&&!params.inventory&&<p><Link href={tyreHref(params,params.page,true)}>Show current {params.w?"manufacturer suggestions":"supplier size combinations"}</Link></p>}
   {!params.valid&&<p role="alert" className={styles.notice}>Select all three dimensions, or clear all filters. A partial size is not a complete tyre match.</p>}
 </>;
}
async function InventoryFilters({params,pending}:{params:Params;pending:Promise<ProductResult>}){
 const plan=tyreShopReadPlan(params,true);
 const [facets,brands]=await Promise.all([plan.sizeFacets?sizeFacets():Promise.resolve([]),plan.brandFacets?brandFacets(params.w,params.p,params.r):Promise.resolve([])]);
 return <><TyreFilters params={params} pending={pending} facets={facets} brands={brands}/><p className={styles.count}>{facets.length?`${facets.length} current supplier size combinations; ${facets.reduce((sum,f)=>sum+Number(f.listing_count),0).toLocaleString("en-GB")} listings before filtering. Final display depends on live evidence checks.`:brands.length?`${brands.length} current manufacturer suggestions for this size.`:"Supplier suggestions unavailable; choose dimensions and manufacturer manually."}</p></>;
}
async function TyreResults({params,pending}:{params:Params;pending:Promise<ProductResult>}){
 const result=await pending;
 const shown=result.entries,next=result.hasNext&&params.page<2000;
 return <>
   <p className={styles.notice}><strong>Important:</strong> Supplier product prices exclude delivery, fitting, balancing, valves and disposal unless the retailer confirms those charges. A matching tyre size alone does not certify vehicle fitment, load or speed requirements. Products shown here are retailer listings, not AVUQO-scored deals.</p>
   {params.valid&&result.available&&<p className={styles.count}>{shown.length} currently source-verified products on this page</p>}
   {shown.length?<section className={styles.grid}>
    {shown.map(t=><article key={t.sku} className={styles.card}>
     <Link href={"/tyres/shop/"+encodeURIComponent(t.sku)} className={styles.photo}>
      <img src={t.image_url} alt={t.title} loading="lazy" referrerPolicy="no-referrer"/>
     </Link>
     <div className={styles.body}>
      <small>{t.brand??"Tyres UK"} · Tyres.net</small>
      <h2><Link href={"/tyres/shop/"+encodeURIComponent(t.sku)}>{t.title}</Link></h2>
      <p>{t.width&&t.profile&&t.rim? `${t.width}/${t.profile} R${t.rim}`:"Full size needs confirmation"}</p>
      <p style={{fontSize:12,lineHeight:1.6}}>Supplier-listed {t.brand??"tyre"} item. Confirm exact tyre size, load/speed rating and fitting charges with the retailer. The source price is per tyre, not a fitted total.</p>
      <small>Exact source SKU {t.sku}</small>
      <strong>{money(Number(t.price))} <small>/ tyre</small></strong>
      <Link className={styles.details} href={"/tyres/shop/"+encodeURIComponent(t.sku)}>View exact product and supplier photos</Link>
      <a className={styles.retailer} target="_blank" rel="sponsored nofollow noopener noreferrer" href={t.affiliate_url}>View at Tyres.net</a>
     </div>
    </article>)}
   </section>:<div className={styles.empty}>{!params.valid?"Choose a complete size or clear the filters.":!result.available?"The current retailer price check is temporarily unavailable. No unverified prices are shown. Please try again.":"No currently verified retailer products match this selection. The authenticated supplier feed is rechecked regularly."}</div>}
   {params.valid&&result.available&&<nav className={styles.pagination} aria-label="Tyre product pages">
    {params.page>1&&<Link href={tyreHref(params,params.page-1)}>Previous</Link>}
    <span>Page {params.page}</span>
    {next&&<Link href={tyreHref(params,params.page+1)}>Next</Link>}
   </nav>}
 </>;
}
export default async function TyreShop({searchParams}:{searchParams:Promise<Filters>}){
 await connection();
 const params=queryParams(await searchParams);
 const plan=tyreShopReadPlan(params,params.inventory);
 const pending=plan.products?products(params.w,params.p,params.r,params.page,params.brand,params.sort):Promise.resolve({entries:[] as Tyre[],available:true,hasNext:false});
 return <main className={styles.page}><Header/>
  <div className={styles.wrap}>
   <nav className={styles.breadcrumb}><Link href="/tyres">Tyres</Link><span>/</span><strong>Shop retailer tyres</strong></nav>
   <p className={styles.eyebrow}>SOURCE-VERIFIED SHOPPING · NOT A FITMENT SERVICE</p>
   <h1>Find the exact tyre size.</h1>
   <p className={styles.lead}>Browse supplier tyre SKUs with current authenticated GBP unit prices, genuine source photographs and tracked retailer links. Check the full specification and suitability for your vehicle before buying.</p>
   <p><Link href={params.valid&&params.w&&params.p&&params.r?`/tyres/find?width=${params.w}&profile=${params.p}&rim=${params.r}`:"/tyres/find"}>Technical variant finder</Link> · <Link href="/tyres/compare">Compare exact models</Link> · <Link href="/shop/retail">Other retailer shopping</Link></p>
   {params.inventory&&params.valid?<Suspense fallback={<><TyreFilters params={params} pending={pending}/><p role="status">Checking available supplier dimensions and manufacturers…</p></>}><InventoryFilters params={params} pending={pending}/></Suspense>:<TyreFilters params={params} pending={pending}/>}
   <Suspense fallback={<p className={styles.notice} role="status">Checking current verified retailer prices… You can set your tyre size above.</p>}><TyreResults params={params} pending={pending}/></Suspense>
  </div><Footer/></main>;
}
