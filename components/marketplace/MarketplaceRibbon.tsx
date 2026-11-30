"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {Compass,ShoppingBag,Scale,Users,Grid3X3,Wrench,CircleDot,Store} from "lucide-react";
import styles from "../../app/marketplace/marketplace.module.css";
const entries=[
 {href:"/shop",label:"Shop",Icon:ShoppingBag},
 {href:"/categories",label:"Categories",Icon:Grid3X3},
 {href:"/partners",label:"Retailers",Icon:Store},
 {href:"/marketplace",label:"Explore",Icon:Compass},
 {href:"/catalogue",label:"Full catalogue",Icon:Grid3X3},
 {href:"/tools",label:"Tools & DIY",Icon:Wrench},
 {href:"/tyres/shop",label:"Tyres",Icon:CircleDot},
 {href:"/marketplace/compare",label:"Compare",Icon:Scale},
 {href:"/whos-who",label:"Who's Who",Icon:Users}
];
export default function MarketplaceRibbon(){
 const path=usePathname();
 return <nav className={styles.marketRibbon} aria-label="Marketplace journeys">
  <div className={styles.shell+" "+styles.marketLinks}>
   <span>AVUQO MARKETPLACE</span>
   {entries.map(({href,label,Icon})=><Link href={href} key={href}
    aria-current={path===href?"page":undefined}><Icon size={14} aria-hidden="true"/>{label}</Link>)}
  </div>
 </nav>;
}
