"use client";
import {useState} from "react";
type Dimension="width"|"profile"|"rim";
type Size=Record<Dimension,number>;
const keys:Dimension[]=["width","profile","rim"];
const bounds:Record<Dimension,[number,number]>={width:[125,385],profile:[20,95],rim:[10,26]};
export default function SizeSelectors({facets,initial}:{facets:Size[];initial:Record<Dimension,number|null>}){
 const [chosen,setChosen]=useState(initial);
 function options(key:Dimension){
  const i=keys.indexOf(key);
  const [min,max]=bounds[key];
  const candidates=facets.length?facets.filter(f=>keys.slice(0,i).every(k=>chosen[k]===null||f[k]===chosen[k])).map(f=>f[key]):Array.from({length:max-min+1},(_,j)=>min+j);
  const value=chosen[key];
  return [...new Set(value===null?candidates:[...candidates,value])].sort((a,b)=>a-b);
 }
 function change(key:Dimension,value:string){
  setChosen(previous=>{
   const next={...previous,[key]:value?Number(value):null};
   const i=keys.indexOf(key);
   for(const later of keys.slice(i+1)) next[later]=null;
   return next;
  });
 }
 return <>{keys.map(key=><label key={key}>{key==="width"?"Width (mm)":key==="profile"?"Profile (%)":"Rim (inches)"}
 <select name={key} value={chosen[key]??""} onChange={event=>change(key,event.currentTarget.value)}>
 <option value="">Choose {key}</option>
 {options(key).map(n=><option value={n} key={n}>{key==="rim"?"R":""}{n}</option>)}
 </select></label>)}</>;
}
