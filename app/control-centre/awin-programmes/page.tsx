import Link from "next/link";
import {connection} from "next/server";
import type {Metadata} from "next";
import {requireControlCentreAccess} from "../../../lib/auth/requireControlCentreAccess";
import {createAdminClient} from "../../../lib/supabase/admin";
import {joinedAwinAdvertisers,joinedInSource} from "../../../lib/awin/joined-catalogue";
import {reconcileJoinedAwin} from "../../../lib/awin/joined-launch-reconciliation";
import {probeJoinedAwinMerchant} from "./actions";
import styles from "./programmes.module.css";
export const instant=false;
export const metadata:Metadata={title:"All joined Awin programmes | AVUQO",robots:{index:false,follow:false}};

type Run={merchant_id:string;merchant_name:string;created_at:string;total_count:number;status:string;permission_status:string};
type Feed={advertiser_id:string;feed_id:string;feed_name:string;listed_products:number;last_imported_source:string;observed_at:string;needs_private_refresh:boolean};
const known:Record<string,{feedId:string;description:string;products:number}[]>={
 "496":[{feedId:"89987",description:"All Products, historical Tooled-Up upload",products:84284}],
 "31539":[{feedId:"74135",description:"SIM-free phones",products:224},{feedId:"97136",description:"SIM-only plans",products:33},{feedId:"97090",description:"Pay-monthly range, needs large importer",products:7729}],
 "12715":[{feedId:"93988",description:"Tyres UK range, needs large importer",products:31354}],
 "15236":[{feedId:"26513",description:"Tyres Pneus Online range, needs large importer",products:20034}],
 "37738":[{feedId:"81201",description:"1pMobile plans",products:10}],
 "118401":[{feedId:"109353",description:"Parking comparison feed",products:60}],
 "128157":[{feedId:"116573",description:"Lyca Mobile plans",products:10}],
 "77952":[{feedId:"119009",description:"Petlibro hero products",products:19}]
};
const statusText=(run:Run|undefined,feedCount:number,knownCount:number)=>{
 if(run)return "Private data imported";
 if(feedCount>0||knownCount>0)return "Feed listed; not imported";
 return "Feed availability unconfirmed";
};
export default async function Page({searchParams}:{searchParams:Promise<{probe?:string;result?:string}>}){
 await connection();
 const {role}=await requireControlCentreAccess();
 const params=await searchParams;
 const probeId=/^\d{2,12}$/.test(params.probe??"")?params.probe:"";
 const probeResult=["available","empty","unavailable"].includes(params.result??"")?params.result:null;
 const admin=createAdminClient();
 const [registry,imports,observations,programmeEvidence]=await Promise.all([
  admin.from("sources").select("metadata").eq("connector_key","awin").maybeSingle(),
  admin.from("feed_import_runs").select("merchant_id,merchant_name,created_at,total_count,status,permission_status")
   .in("status",["private_review","importing"]).order("created_at",{ascending:false}).limit(150),
  admin.from("awin_feed_update_observations").select("advertiser_id,feed_id,feed_name,listed_products,last_imported_source,observed_at,needs_private_refresh").limit(1000),
  admin.from("affiliate_programs").select("external_account_id,programme_name,status,terms_checked_at").eq("provider","awin").limit(100)
 ]);
 const validRegistry=registry.data&&!registry.error;
 const rows=(imports.data??[]) as Run[],feeds=(observations.data??[]) as Feed[];
 const latest=new Map<string,Run>();
 for(const row of rows)if(!latest.has(row.merchant_id))latest.set(row.merchant_id,row);
 const grouped=new Map<string,Feed[]>();
 for(const feed of feeds)grouped.set(feed.advertiser_id,[...(grouped.get(feed.advertiser_id)??[]),feed]);
 const joined=joinedAwinAdvertisers.map(([id,name])=>{
  const recorded=grouped.get(id)??[],observedIds=new Set(recorded.map(f=>f.feed_id));
  const remaining=(known[id]??[]).filter(f=>!observedIds.has(f.feedId));
  const run=latest.get(id),membership=Boolean(validRegistry&&joinedInSource(registry.data?.metadata,id));
  return {id,name,recorded,remaining,run,membership,
   listed:recorded.length+remaining.length,
   status:statusText(run,recorded.length,remaining.length)};
 });
 const staged=joined.filter(p=>p.run?.status==="private_review").length;
 const reconciled=reconcileJoinedAwin(registry.data?.metadata,programmeEvidence.data??[],rows);
 const joinedCount=reconciled.filter(p=>p.joinedObserved).length;
 const readyCount=reconciled.filter(p=>p.needsEvidence.length===0).length;
 const canProbeToken=Boolean(process.env.AWIN_ACCESS_TOKEN&&process.env.AWIN_PUBLISHER_ID);
 const specificAdvertiserConfigured=Boolean(process.env.AWIN_ADVERTISER_ID);
 return <main className={styles.page}>
  <nav className={styles.breadcrumb}><Link href="/control-centre">Control Centre</Link><span>/</span><Link href="/control-centre/feed-imports">Feed imports</Link><span>/</span>All Awin programmes</nav>
  <header className={styles.header}>
   <p className={styles.eyebrow}>SOURCE CONTROL · ALL JOINED ADVERTISERS</p>
   <h1>Every accepted Awin programme, in one place.</h1>
   <p>Nothing is excluded because its feed is large or because it offers a service rather than physical products. This register includes the 26 owner-confirmed programmes from 30 November 2026, retaining the original 16 historical membership observations separately from current source-registry evidence and publication permissions.</p>
  </header>
  <div className={styles.metrics}>
   <div><strong>{joinedCount}</strong><span>Joined confirmed in source registry</span></div>
   <div><strong>{staged}</strong><span>With completed private imports</span></div>
   <div><strong>{joined.filter(p=>p.listed>0).length}</strong><span>With recorded or historical feed references</span></div>
   <div><strong>{readyCount}</strong><span>Advertisers with all recorded release evidence</span></div>
  </div>
  {(registry.error||imports.error||observations.error||programmeEvidence.error)&&<p className={styles.warning} role="alert">Some live source information is unavailable. Historical feed references are labelled separately and no merchant activation is assumed.</p>}
  <section className={styles.guidance} aria-labelledby="awin-reconciliation-heading">
   <h2 id="awin-reconciliation-heading">Joined with Awin is not the same as cleared for an AVUQO offer</h2>
   <p><strong>{joinedCount} programmes have joined membership recorded in the source registry.</strong> The original 16 historical observations remain part of the record. Joining is not permission to reuse images or publish product prices; the independent internal programme register, feed/price rights and per-offer releases must still be reconciled. No new application is implied by a pending internal status.</p>
   <p><strong>Awin connectivity:</strong> publisher ID and access token {canProbeToken?"present":"incomplete"}; legacy single-advertiser ingestion selection {specificAdvertiserConfigured?"configured":"not configured"}. The owner can now test each source-registry-confirmed merchant\u0027s Enhanced Feed independently without changing the production advertiser selection or writing imported rows. These are presence/access checks, never publication permission. No credentials are displayed.</p>
   <p>To get real priced products live: check the exact Awin advertiser ID and current membership, record approval/feed/image permissions and expiry, verify the provider feed and fresh prices, then release the first qualifying offer through the existing owner-only approval workflow.</p>
   <div className={styles.actions}>
    <Link href="/control-centre/awin-advertisers">Record existing approvals and release offers</Link>
    <Link href="/control-centre/awin-feed-updates">Check feed freshness</Link>
    <Link href="/control-centre/product-readiness">Verify canonical products</Link>
    <Link href="/products">See current public products</Link>
   </div>
  </section>
  {probeId&&probeResult&&joined.some(x=>x.id===probeId&&x.membership)&&
    <p role="status" className={styles.warning}>Awin {probeId} feed probe: {probeResult==="available"?"Awin returned recognisable offer records (private connectivity only)":probeResult==="empty"?"Feed responded, but no usable offers were returned":"Feed could not be verified at this time"}. This is not evidence of publication rights, image permissions, current prices, tracking or approval to turn on ingestion.</p>}
  <section className={styles.guidance} aria-labelledby="merchant-evidence-heading">
   <h2 id="merchant-evidence-heading">Merchant-by-merchant reconciliation</h2>
   <p>Evidence status below is from AVUQO records, not a fresh API membership check. A recorded staged import is private and may contain duplicate rows across uploads.</p>
   <div className={styles.reconciliationList}>
    {reconciled.map(merchant=><article key={merchant.id} className={styles.reconciliationItem}>
     <div><strong>{merchant.name}</strong> <small>Awin {merchant.id}</small></div>
     <p>Membership: {merchant.joinedObserved?"joined observed in source registry":"not independently confirmed"} · Internal programme: {merchant.internalStatus} · Historic staged rows: {merchant.historicalImportRows.toLocaleString("en-GB")} across {merchant.privateImportRuns} runs</p>
     {merchant.needsEvidence.length?
      <p><strong>Still required:</strong> {merchant.needsEvidence.join("; ")}</p>:
      <p><strong>Recorded evidence complete.</strong> Current product, price, tracking and image checks still apply.</p>}
     <Link href="/control-centre/awin-advertisers">Complete this merchant&apos;s release review</Link>
     {role==="owner"&&merchant.joinedObserved&&canProbeToken&&<form action={probeJoinedAwinMerchant}>
       <input type="hidden" name="advertiser_id" value={merchant.id}/>
       <button type="submit" className={styles.probeAction}>Check live feed access (no import)</button>
      </form>}
    </article>)}
   </div>
  </section>
  <section className={styles.guidance}>
   <strong>Full-range ingestion approach</strong>
   <p>Use the existing CSV importer for feeds up to 2,500 rows. The 84,284-row Tooled-Up importer is presently merchant-specific and cannot be used for tyres or other advertisers. Bigger and specialised feeds require a generalised resumable importer with merchant validation, careful overlap deduplication and separate service/contract taxonomy. Feed credentials and authorised product usage must be verified before automation.</p>
   <div className={styles.actions}><Link href="/control-centre/general-feed-import">Open general large-feed importer</Link><Link href="/control-centre/feed-imports#standard-awin-upload">Small CSV importer</Link><Link href="/control-centre/feed-list-audit">Audit full Awin feed list</Link><Link href="/control-centre/tyre-supplier-onboarding">Second tyre supplier status</Link><Link href="/control-centre/awin-feed-updates">Check source freshness</Link></div>
  </section>
  <section className={styles.programmes} aria-label="All accepted Awin programmes">
   {joined.map(p=><article className={styles.card} key={p.id}>
    <div className={styles.top}><div><span className={styles.id}>AWIN {p.id}</span><h2>{p.name}</h2></div><span className={styles.state}>{p.status}</span></div>
    <p className={styles.membership}>{p.membership?"Joined in live source registry":"Live joined status not currently confirmed"} · Publication/image rights unverified</p>
    {p.run&&<p className={styles.import}>Latest import: {p.run.total_count.toLocaleString("en-GB")} records, {p.run.status==="private_review"?"private review":"import still running"} · {new Date(p.run.created_at).toLocaleDateString("en-GB",{timeZone:"UTC"})}</p>}
    {p.recorded.length>0&&<div className={styles.feedBox}><strong>Feed observations ({p.recorded.length})</strong>{p.recorded.slice(0,8).map(f=><div key={f.feed_id} className={styles.feed}><span>{f.feed_name||"Feed"} · ID {f.feed_id}</span><span>{f.listed_products.toLocaleString("en-GB")} listed</span></div>)}{p.recorded.length>8&&<small>+ {p.recorded.length-8} additional feed entries. Use the feed inventory audit for all.</small>}</div>}
    {p.remaining.length>0&&<div className={styles.feedBox}><strong>From 4 November inventory / prior upload</strong>{p.remaining.map(f=><div key={f.feedId} className={styles.feed}><span>{f.description} · ID {f.feedId}</span><span>{f.products.toLocaleString("en-GB")} listed</span></div>)}</div>}
    {!p.listed&&<p className={styles.unknown}>No current feed entry has been recorded for this programme. Check the official Awin feed inventory or its affiliate service linking arrangements; do not infer that it has no products.</p>}
    <div className={styles.cardActions}>
     <Link href="/control-centre/feed-list-audit">Verify feed list</Link>
     <Link href="/control-centre/feed-imports#standard-awin-upload">Stage eligible CSV privately</Link>
    </div>
   </article>)}
  </section>
  <p className={styles.disclaimer}>Inventory sizes and feed IDs are indicative snapshots, not evidence that a feed download works today. Automation is governed by the current source and system controls. No customer-facing listings, prices, product images or affiliate checkout links are activated by this register.</p>
 </main>;
}
