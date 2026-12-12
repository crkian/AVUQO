import "server-only";
import {createAdminClient} from "../supabase/admin";
import {readShoppingReleases,type ShoppingRelease} from "./shopping-release-reader";
import {departmentBySlug} from "../categories/browse-tree";
import {RETAIL_SHOP_PARTNERS} from "../partners/advertiser-directory";
import {knownRetailSubcategory} from "../categories/retail-classification";
import {cleanShopSearch,SHOP_PAGE_SIZE} from "./shop-filters";

export async function shoppingCatalogueEnabled():Promise<boolean>{
 try{
  const {data,error}=await createAdminClient().from("system_controls").select("control_key,enabled")
   .in("control_key",["global_emergency_stop","source_ingestion","shopping_publishing"]);
  if(error||!data)return false;
  const controls=new Map(data.map(x=>[x.control_key,x.enabled]));
  return controls.get("global_emergency_stop")===false&&controls.get("source_ingestion")===true&&controls.get("shopping_publishing")===true;
 }catch{return false;}
}
export type RetailQuery={q?:string|string[];merchant?:string|string[];page?:string|string[];sort?:string|string[];department?:string|string[];subcategory?:string|string[]};
export async function ordinaryShoppingPage(input:RetailQuery):Promise<{enabled:boolean;offers:ShoppingRelease[];q:string;merchant:string;department:string;subcategory:string;page:number;sort:string;hasNext:boolean;maxPage:number}>{
 const q=cleanShopSearch(input.q);
 const rawDepartment=Array.isArray(input.department)?input.department[0]:input.department;
 const department=typeof rawDepartment==="string"?departmentBySlug(rawDepartment)?.slug??"":"";
 const invalidDepartment=typeof rawDepartment==="string"&&rawDepartment.length>0&&!department;
 const rawSubcategory=Array.isArray(input.subcategory)?input.subcategory[0]:input.subcategory;
 const subcategory=knownRetailSubcategory(department,rawSubcategory);
 const invalidSubcategory=Boolean(rawSubcategory)&&!subcategory;
 const maxPage=process.env.AWIN_CATALOGUE_SCALE_ENABLED==="true"?1000:100;
 const pageNum=Number(Array.isArray(input.page)?input.page[0]:input.page);
 const page=Number.isInteger(pageNum)&&pageNum>=1&&pageNum<=maxPage?pageNum:1;
 const rawSort=Array.isArray(input.sort)?input.sort[0]:input.sort;
 const sort=rawSort==="price-low"||rawSort==="price-high"?rawSort:"recent";
 const rawMerchant=Array.isArray(input.merchant)?input.merchant[0]:input.merchant;
 const partner=RETAIL_SHOP_PARTNERS.find(p=>p.slug===rawMerchant);
 const invalidMerchant=typeof rawMerchant==="string"&&rawMerchant.length>0&&!partner;
 const merchant=partner?.slug??"";
 const empty={enabled:false,offers:[] as ShoppingRelease[],q,merchant,department,subcategory,page,sort,hasNext:false,maxPage};
 if(invalidDepartment)return {...empty,department:rawDepartment.slice(0,80),enabled:await shoppingCatalogueEnabled()};
 if(invalidSubcategory)return {...empty,subcategory:typeof rawSubcategory==="string"?rawSubcategory.slice(0,80):"",merchant:invalidMerchant?rawMerchant:merchant,enabled:await shoppingCatalogueEnabled()};
 if(invalidMerchant)return {...empty,merchant:rawMerchant,enabled:await shoppingCatalogueEnabled()};
 if(!await shoppingCatalogueEnabled())return empty;
 try{
  const offset=(page-1)*SHOP_PAGE_SIZE;
  const db=createAdminClient();
  const args={p_query:q,p_advertiser:partner?.advertiserId??"",p_sort:sort,p_offset:offset,p_limit:SHOP_PAGE_SIZE+1};
  const {data,error}=subcategory?await db.rpc("shopping_catalogue_subcategory_page_ids",{...args,p_department:department,p_subcategory:subcategory}):department?await db.rpc("shopping_catalogue_department_page_ids",{...args,p_department:department}):await db.rpc("shopping_catalogue_page_ids",args);
  if(error||!Array.isArray(data))return empty;
  const ids=(data as {offer_id:string}[]).slice(0,SHOP_PAGE_SIZE).map(r=>r.offer_id);
  const admitted=await readShoppingReleases(ids);
  const byId=new Map(admitted.map(x=>[x.offerId,x]));
  return {...empty,enabled:true,offers:ids.flatMap(id=>{const item=byId.get(id);return item&&(!department||item.department===department)&&(!subcategory||item.subcategory===subcategory)?[item]:[];}),hasNext:data.length>SHOP_PAGE_SIZE&&page<maxPage};
 }catch{return empty;}
}
