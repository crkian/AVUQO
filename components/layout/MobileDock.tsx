"use client";
import Link from "next/link";
import {Heart,House,Grid3X3,ShoppingBag,Search,UserRound} from "lucide-react";
import {usePathname} from "next/navigation";
import styles from "./MobileDock.module.css";
const links=[
 {href:"/",label:"Home",Icon:House},
 {href:"/shop/retail",label:"Shop",Icon:ShoppingBag},
 {href:"/search",label:"Search",Icon:Search},
 {href:"/categories",label:"Categories",Icon:Grid3X3},
 {href:"/saved",label:"Saved",Icon:Heart},
 {href:"/account",label:"Account",Icon:UserRound}
];
export default function MobileDock({signedIn}:{signedIn:boolean}){
 const path=usePathname();
 return <nav className={styles.dock} aria-label="Mobile quick navigation">
   {links.map(({href,label,Icon})=>{
    const actual=label==="Account"&&!signedIn?"/login":href;
    const active=path===href || path.startsWith(href+"/") || (label==="Shop"&&(path==="/shop"||path.startsWith("/shop/"))) || (href==="/account"&&path==="/login");
    return <Link key={label} href={actual}
      aria-current={active?"page":undefined}
      className={styles.item+(active?" "+styles.active:"")}>
       <Icon size={21} aria-hidden="true"/><span>{label}</span>
    </Link>;
   })}
 </nav>;
}
