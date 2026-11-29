import {Suspense} from "react";
import {connection} from "next/server";
import Link from "next/link";
import type {Metadata} from "next";
import {Search,ArrowRight,ShieldCheck} from "lucide-react";
import Header from "../../components/layout/Header";import Footer from "../../components/layout/Footer";
import {ordinaryShoppingPage} from "../../lib/products/shopping-catalogue";
import {verifiedProductIndex} from "../../lib/products/public-catalog";
import {cardDescription} from "../../lib/products/listing-description";
import styles from "./page.module.css";
export const metadata:Metadata={title:"Search AVUQO",description:"Search verified products and explore AVUQO's thoughtful shopping and service departments.",robots:{index:false,follow:true}};
type Props={searchParams:Promise<{q?:string}>};
const rooms=[["Shopping","/shopping"],["Groceries","/groceries"],["Home","/home"],["Tech","/tech"],["Travel","/travel"],["Motoring","/motoring"],["Insurance","/insurance"],["Broadband","/broadband"],["Christmas","/christmas"],["Black Friday","/black-friday"]];
async function Results({searchParams}:Props){
 await connection();
 const {q:input}=await searchParams;
 const query=String(input??"").trim().slice(0,120);
 const words=query.toLowerCase().split(/\s+/).filter(Boolean);
 const [all,retail]=await Promise.all([verifiedProductIndex(60),query?ordinaryShoppingPage({q:query}):Promise.resolve(null)]);
 const filtered=words.length?all.filter(({product,offers})=>{
  const hay=[product.canonical_title,product.brand,product.model,product.description,...offers.map(o=>o.published.category)].filter(Boolean).join(" ").toLowerCase();
  return words.every(w=>hay.includes(w));
 }):all;
 return <><section className={styles.hero}><div className="shell"><p className={styles.kicker}>AVUQO Search</p><h1>{query?<>Looking for <em>{query}</em>?</>:"Find what’s worth it."}</h1><p>Take a thoughtful look around. Live product listings only appear once their sources and prices pass our checks.</p><form className={styles.search} action="/search" method="get" role="search"><Search size={22}/><input name="q" defaultValue={query} placeholder="What would you like to find?" aria-label="Search AVUQO" required/><button type="submit">Search <ArrowRight size={16}/></button></form></div></section>
 {query&&<section className={`shell ${styles.results}`} aria-label="Everyday retail search results"><p className={styles.kicker}>Everyday shopping</p><h2>{retail?.enabled?retail.offers.length? "Matching retail offers":"No eligible offers on this retail results page":"Retail prices currently unavailable"}</h2><p className={styles.note}>Current verified item prices, not necessarily discounts. Delivery may be extra. <Link href={"/shop/retail?q="+encodeURIComponent(query)}>Browse all retail search pages and filters <ArrowRight size={16}/></Link></p>{retail?.enabled&&retail.offers.length>0&&<div className={styles.productGrid}>{retail.offers.slice(0,12).map(offer=><Link key={offer.offerId} href={"/shop/offer/"+offer.offerId} className={styles.product}><span className={styles.productArt}>{offer.gallery[0]?<img src={offer.gallery[0]} alt="" loading="lazy" referrerPolicy="no-referrer" style={{width:"100%",height:"100%",objectFit:"contain"}}/>:"Q"}</span><div><small>{offer.brand??offer.merchantName}</small><h3>{offer.title}</h3><p>{offer.merchantName}</p><p>{new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP"}).format(offer.price)}</p><strong>View retail offer <ArrowRight size={16}/></strong></div></Link>)}</div>}</section>}
 <section className={`shell ${styles.results}`}><p className={styles.kicker}>Source-verified product guides</p><h2>{filtered.length?`${filtered.length} matching product ${filtered.length===1?"guide":"guides"}`:"No verified product matches just yet."}</h2><p className={styles.note}>{filtered.length?"This is a short preview of currently eligible products, not the entire indexed retailer catalogue.":"This quick search previews a small eligible set. More offers may exist elsewhere in the full retailer catalogue."} <Link href={"/shop"+(query?"?q="+encodeURIComponent(query):"")}>Search the full live shop and filter retailers <ArrowRight size={16}/></Link></p>
 {filtered.length>0&&<div className={styles.productGrid}>{filtered.map(({product,offers})=><Link key={product.id} href={`/products/${product.slug}`} className={styles.product}><span className={styles.productArt}>{offers.find(offer=>offer.published.image_url)?.published.image_url?<img src={offers.find(offer=>offer.published.image_url)?.published.image_url??""} alt="" loading="lazy" referrerPolicy="no-referrer" style={{width:"100%",height:"100%",objectFit:"contain"}}/>:"Q"}</span><div><small>{product.brand??"Product"} · {offers[0]?.published.category}</small><h3>{product.canonical_title}</h3><p style={{fontSize:12,lineHeight:1.6}}>{cardDescription(product.description,180)}</p><p>{offers[0]?.published.merchant} · {offers.length} eligible {offers.length===1?"offer":"offers"}</p><p>From £{Math.min(...offers.map(o=>Number(o.offer.total_price??o.offer.price))).toFixed(2)} · Check current retailer terms</p><strong>Open product <ArrowRight size={16}/></strong></div></Link>)}</div>}
 </section><section className={`shell ${styles.departments}`}><div className={styles.roomHeading}><div><p className={styles.kicker}>Try another room</p><h2>Explore by department.</h2></div><Link href="/categories">All categories <ArrowRight size={16}/></Link></div><div className={styles.chips}>{rooms.map(([title,url])=><Link key={url} href={url}>{title}<ArrowRight size={15}/></Link>)}</div><div className={styles.trust}><ShieldCheck size={20}/> No fictional discounts, no commission-led organic results. <Link href="/editorial-policy">Our editorial standards</Link>.</div></section></>;
}
export default function Page(props:Props){return <main><Header/><Suspense fallback={<div className="shell section">Searching verified sources…</div>}><Results {...props}/></Suspense><Footer/></main>}
