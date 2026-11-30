"use client";
import Link from "next/link";
import {ArrowRight,ChevronRight,Search,ShieldCheck} from "lucide-react";
import {useMemo,useState} from "react";
import {BROWSE_DEPARTMENTS,DEPARTMENT_GROUPS,departmentHref,topicHref} from "../../lib/categories/browse-tree";
import {departmentBlueprint,departmentHref as productHref} from "../../lib/products/department-showrooms";
import {DEPARTMENT_SHOP_LINKS,filterDepartments} from "../../lib/marketplace/journeys";
import styles from "./DepartmentExplorer.module.css";
export default function DepartmentExplorer({
 variant="directory",onNavigate
}:{variant?:"directory"|"menu";onNavigate?:()=>void}){
 const [selectedSlug,setSelectedSlug]=useState("home");
 const [filter,setFilter]=useState("");
 const matches=useMemo(()=>filterDepartments(filter),[filter]);
 const selected=matches.find(d=>d.slug===selectedSlug)??matches[0];
 const visual=selected&&variant==="directory"?departmentBlueprint(selected.slug)?.visual:undefined;
 const count=BROWSE_DEPARTMENTS.reduce((sum,d)=>sum+d.topics.length,0);
 return <div className={styles.explorer+" "+styles[variant]}>
  <div className={styles.topBar}><div><span className={styles.kicker}>Explore the full directory</span>
   <h2>{variant==="menu"?"Shop by department":"25 departments. More ways to explore."}</h2>
   <p>{count} curated browse topics. Actual prices and availability only appear when verified.</p></div>
   {variant==="directory"&&<span className={styles.total}>{BROWSE_DEPARTMENTS.length} departments</span>}
  </div>
  <label className={styles.filter}><Search size={17}/><span className={styles.srOnly}>Filter departments and topics</span>
   <input value={filter} onChange={event=>setFilter(event.currentTarget.value)} placeholder="Find a department or topic" autoComplete="off"
     aria-label="Filter departments and topics" maxLength={70}/></label>
  {variant==="directory"&&<nav className={styles.directLinks} aria-label="Shop any department"><strong>Go straight to products</strong><div>{DEPARTMENT_SHOP_LINKS.filter(link=>matches.some(d=>link.href===productHref(d))).map(link=><Link href={link.href} key={link.href} onClick={onNavigate}>{link.label}<ChevronRight size={14}/></Link>)}</div></nav>}
  <div className={styles.columns}>
   <div className={styles.list} aria-label="Departments">
    {DEPARTMENT_GROUPS.map(group=>{
      const visible=BROWSE_DEPARTMENTS.filter(d=>group.slugs.some(slug=>slug===d.slug)&&matches.some(m=>m.slug===d.slug));
      return visible.length?<section key={group.label} className={styles.group}>
       <h3>{group.label}</h3>
       {visible.map(d=><div key={d.slug} className={styles.listRow}>
        <button type="button" aria-pressed={selected?.slug===d.slug}
          aria-label={"Show "+d.name+" subcategories"} onClick={()=>setSelectedSlug(d.slug)}
          className={styles.selectButton}>{d.name}<ChevronRight size={14} aria-hidden="true"/></button>
        {variant==="menu"&&<Link className={styles.quickShop} href={productHref(d)} onClick={onNavigate} aria-label={"Shop "+d.name}>Shop</Link>}
       </div>)}
      </section>:null;
    })}
   </div>
   <div className={styles.detail} aria-live="polite">
    {selected?<div className={styles.detailInner} data-tone={selected.theme}>
     {visual&&<div className={styles.illustration} style={{backgroundImage:`url("${visual}")`}} aria-hidden="true"/>}
     <div className={styles.detailCopy}>
      <span className={styles.kicker}>Explore {selected.name}</span>
      <h3>{selected.name}</h3><p>{selected.intro}</p>
      <div className={styles.actions}><Link className={styles.parentLink} href={departmentHref(selected)} onClick={onNavigate}>
       Open department <ArrowRight size={16}/></Link>
       <Link className={styles.parentLink} href={productHref(selected)} onClick={onNavigate}>Browse products <ArrowRight size={16}/></Link>
       <Link className={styles.parentLink} href={"/shop/retail?department="+encodeURIComponent(selected.slug)} onClick={onNavigate}>Shop verified retail offers <ArrowRight size={16}/></Link></div>
     </div>
     <div className={styles.topics}>
      <h4>Explore subcategories</h4>
      <div>{selected.topics.map(topic=><Link key={topic} href={topicHref(topic)} onClick={onNavigate}>
         {topic}<ChevronRight size={15} aria-hidden="true"/></Link>)}</div>
     </div>
     <p className={styles.guidance}><ShieldCheck size={16}/>{selected.advice}</p>
    </div>:<div className={styles.noMatches}>No matching departments. Try a broader term or visit the full directory.</div>}
   </div>
  </div>
  <div className={styles.footer}><span>Browse topics are not guaranteed live offers.</span>
   <Link href="/categories" onClick={onNavigate}>View all departments <ArrowRight size={15}/></Link></div>
 </div>;
}
