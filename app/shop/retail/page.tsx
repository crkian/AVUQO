import Link from "next/link";
import {publicPageMetadata} from "../../../lib/site/seo";
import {ArrowRight,Package,ShieldCheck} from "lucide-react";
import {connection} from "next/server";
import Header from "../../../components/layout/Header";
import Footer from "../../../components/layout/Footer";
import {ordinaryShoppingPage,type RetailQuery} from "../../../lib/products/shopping-catalogue";
import {BROWSE_DEPARTMENTS,departmentBySlug} from "../../../lib/categories/browse-tree";
import {PARTNERS,RETAIL_SHOP_PARTNERS} from "../../../lib/partners/advertiser-directory";
import {retailSubcategories} from "../../../lib/categories/retail-classification";
import {retailSubcategoryLinks} from "../../../lib/products/shopping-presentation";
import styles from "../page.module.css";
// Decide eligibility before streaming HTML; no prerendered price or soft 404.
export const instant = false;
export async function generateMetadata({searchParams}:{searchParams:Promise<RetailQuery>}){
 const input=await searchParams;
 const filtered=Object.values(input).some(v=>Array.isArray(v)?v.some(Boolean):Boolean(v));
 return publicPageMetadata({title:"Everyday shopping and retailer prices",description:"Browse current eligible UK retail products by department and retailer. Check product details, availability and prices.",path:"/shop/retail",index:!filtered});
}
const money=(n:number)=>new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP"}).format(n);
export default async function RetailShelf({searchParams}:{searchParams:Promise<RetailQuery>}){
 await connection();
 const data=await ordinaryShoppingPage(await searchParams);
 // Keep the requested shopping route available without displaying unverified offers.
 const selectedPartner=PARTNERS.find(p=>p.slug===data.merchant);
 const department=departmentBySlug(data.department);
 const stockedDepartments=[...new Set(data.offers.map(o=>o.department))].flatMap(key=>{const d=departmentBySlug(key);return d?[d]:[];});
 const subcategories=retailSubcategoryLinks(data.offers);
 const productTypes=retailSubcategories(data.department);
 const departmentFilterHref=(slug:string)=>"/shop/retail?"+new URLSearchParams({q:data.q,merchant:data.merchant,department:slug,sort:data.sort,page:"1"}).toString();
 const href=(page:number)=>"/shop/retail?"+new URLSearchParams({q:data.q,merchant:data.merchant,department:data.department,subcategory:data.subcategory,sort:data.sort,page:String(page)}).toString();
 return <><Header/><main className={styles.page}><section className={styles.hero}><div className="shell">
 <nav className={styles.breadcrumb}><Link href="/shop">Shop</Link><span>/</span><Link href="/shop/retail">Retail offers</Link>{department&&<><span>/</span><Link href={"/categories/"+department.slug+"/products"}>{department.name}</Link></>}</nav>
 <h1>{department?`Shop ${department.name}${selectedPartner?" at "+selectedPartner.name:""}`:selectedPartner?`Shop ${selectedPartner.name}`:"Everyday retail offers"}</h1><p>Verified current item prices, independently of deal scores. A listing is not a claim of savings or best market price.</p><div className={styles.heroActions}><Link href="/partners">Explore all retailer and service studios <ArrowRight size={16}/></Link><Link href="/categories">Browse departments <ArrowRight size={16}/></Link><Link href="/tyres/shop">Specialist tyre shopping <ArrowRight size={16}/></Link>{selectedPartner&&<Link href={"/partners/"+selectedPartner.slug}>Visit retailer studio <ArrowRight size={16}/></Link>}</div>
 </div></section><div className={"shell "+styles.content}>
 <form className={styles.controls} method="get" action="/shop/retail">
 <label className={styles.searchField}>Search products or retailers<input type="search" name="q" defaultValue={data.q} maxLength={80}/></label>
 <label className={styles.selector}>Retailer<select name="merchant" defaultValue={data.merchant}><option value="">All retailers</option>{data.merchant&&!RETAIL_SHOP_PARTNERS.some(p=>p.slug===data.merchant)&&<option value={data.merchant}>Unavailable retail filter</option>}{RETAIL_SHOP_PARTNERS.map(p=><option key={p.slug} value={p.slug}>{p.name}</option>)}</select></label>
 <label className={styles.selector}>Department<select name="department" defaultValue={data.department}><option value="">All departments</option>{data.department&&!department&&<option value={data.department}>Unavailable department filter</option>}{BROWSE_DEPARTMENTS.map(d=><option key={d.slug} value={d.slug}>{d.name}</option>)}</select></label>
 {department&&<label className={styles.selector}>Product type<select name="subcategory" defaultValue={data.subcategory}><option value="">All product types</option>{data.subcategory&&!productTypes.includes(data.subcategory)&&<option value={data.subcategory}>Unavailable product type</option>}{productTypes.map(s=><option key={s} value={s}>{s}</option>)}</select></label>}
 {!department&&data.subcategory&&<input type="hidden" name="subcategory" value={data.subcategory}/>}
 <label className={styles.selector}>Sort<select name="sort" defaultValue={data.sort}><option value="recent">Recently checked</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option></select></label>
 <div className={styles.filterActions}><button type="submit">Search</button><Link href="/shop/retail">Clear filters</Link><Link href="/shop">Back to shopping</Link></div></form>
 {!department&&stockedDepartments.length>0&&<nav className={styles.heroActions} aria-label="Departments represented on this page"><span>Shop departments shown:</span>{stockedDepartments.map(d=><Link key={d.slug} href={departmentFilterHref(d.slug)}>{d.name} <ArrowRight size={15}/></Link>)}</nav>}
 {subcategories.length>0&&<nav className={styles.heroActions} aria-label="Subcategories represented on this page"><span>Product types on this page:</span>{subcategories.map(s=><Link key={s.department+":"+s.label} href={"/shop/retail?"+new URLSearchParams({department:s.department,merchant:data.merchant,q:data.q,subcategory:s.label,sort:data.sort}).toString()}>{s.label} <ArrowRight size={15}/></Link>)}</nav>}
 {data.subcategory&&<p>Product type: <strong>{data.subcategory}</strong> · <Link href={departmentFilterHref(data.department)}>All product types</Link></p>}
 <div className={styles.resultsHeading}><h2>{data.enabled?`${data.offers.length} verified offers on this page`:"Retail prices temporarily unavailable"}</h2><p>Item prices only; delivery may be extra. Use retailer and product filters to narrow large catalogues. When changing department, select All product types first.</p></div>
 <div className={styles.grid}>{data.offers.map(offer=><article key={offer.offerId} className={styles.card}>
 <Link className={styles.cardPrimary} href={"/products/"+offer.slug}><span className={styles.image}>{offer.gallery[0]?<img src={offer.gallery[0]} alt="" loading="lazy" referrerPolicy="no-referrer"/>:<Package size={40} strokeWidth={1.25} aria-hidden="true"/>}</span><span className={styles.cardBody}><small className={styles.brand}>{offer.brand??offer.merchantName}</small><strong>{offer.title}</strong><small>{offer.merchantName}</small>{offer.subcategory&&<small>{offer.subcategory}</small>}{offer.model&&<small>{offer.model}</small>}<span className={styles.price}>{money(offer.price)}</span><small className={styles.retailStock}><ShieldCheck size={13} aria-hidden="true"/>{offer.stock==="in_stock"?"Supplier reports in stock":"Supplier reports limited stock"}</small><small>SKU {offer.sku}</small><span className={styles.view}>View product details</span></span></Link></article>)}</div>
 {!data.enabled&&<div role="status" className={styles.noItems}><h3>Retail prices are currently unavailable.</h3><p>AVUQO cannot display current offers until its publication and source checks succeed. Your search and filters have been retained.</p><div><Link href={href(data.page)}>Try again</Link><Link href="/partners">Browse retailer studios</Link><Link href="/categories">Browse departments</Link></div></div>}
 {data.enabled&&!data.offers.length&&<div role="status" className={styles.noItems}><h3>No currently verified retail offers on this page.</h3><p>Explore the retailer studio or other suppliers without assuming current prices or stock.</p><div>{selectedPartner&&<Link href={"/partners/"+selectedPartner.slug}>Retailer studio</Link>}<Link href="/shop/retail">All eligible retail listings</Link><Link href="/partners">All retailer and service studios</Link></div></div>}
 <nav className={styles.pagination} aria-label="Retail offer pages">{data.page>1?<Link href={href(data.page-1)}>Previous</Link>:<span/>}<span>Page {data.page}</span>{data.hasNext?<Link href={href(data.page+1)}>Next</Link>:<span/>}</nav>
 {data.enabled&&<form method="get" action="/shop/retail" aria-label="Jump to retail page"><input type="hidden" name="q" value={data.q}/><input type="hidden" name="merchant" value={data.merchant}/><input type="hidden" name="department" value={data.department}/><input type="hidden" name="subcategory" value={data.subcategory}/><input type="hidden" name="sort" value={data.sort}/><label>Go to page <input name="page" type="number" min={1} max={data.maxPage} defaultValue={data.page} required/></label><button type="submit">Go</button></form>}
 <p className={styles.disclosure}>Some retailer links may earn commission. Commission does not influence price ordering. <Link href="/affiliate-disclosure">Affiliate disclosure</Link>.</p>
 </div></main><Footer/></>;
}
