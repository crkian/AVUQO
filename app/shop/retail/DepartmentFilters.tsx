"use client";
import {useState} from "react";

type DepartmentOption={slug:string;name:string;productTypes:string[]};
export default function DepartmentFilters({departments,initialDepartment,initialSubcategory,selectorClass}:{departments:DepartmentOption[];initialDepartment:string;initialSubcategory:string;selectorClass:string}){
 const [selection,setSelection]=useState({department:initialDepartment,subcategory:initialSubcategory});
 const selected=departments.find(d=>d.slug===selection.department);
 return <>
  <label className={selectorClass}>Department<select name="department" value={selection.department} onChange={e=>setSelection({department:e.target.value,subcategory:""})}>
   <option value="">All departments</option>
   {selection.department&&!selected&&<option value={selection.department}>Unavailable department filter</option>}
   {departments.map(d=><option key={d.slug} value={d.slug}>{d.name}</option>)}
  </select></label>
  {selected?<label className={selectorClass}>Product type<select name="subcategory" value={selection.subcategory} onChange={e=>setSelection(s=>({...s,subcategory:e.target.value}))}>
   <option value="">All product types</option>
   {selection.subcategory&&!selected.productTypes.includes(selection.subcategory)&&<option value={selection.subcategory}>Unavailable product type</option>}
   {selected.productTypes.map(s=><option key={s} value={s}>{s}</option>)}
  </select></label>:selection.subcategory?<input type="hidden" name="subcategory" value={selection.subcategory}/>:null}
 </>;
}
