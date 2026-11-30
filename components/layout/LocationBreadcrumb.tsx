"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {ChevronRight} from "lucide-react";
import {locationTrail} from "../../lib/marketplace/journeys";
export default function LocationBreadcrumb(){
 const trail=locationTrail(usePathname());
 if(!trail.length)return null;
 return <nav className="shell location-breadcrumb" aria-label="Breadcrumb"><ol>{trail.map((crumb,i)=><li key={crumb.href}>{i>0&&<ChevronRight size={13} aria-hidden="true"/>}{i===trail.length-1?<span aria-current="page">{crumb.label}</span>:<Link href={crumb.href}>{crumb.label}</Link>}</li>)}</ol></nav>;
}
