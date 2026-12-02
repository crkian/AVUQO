import {classifyRetailProduct} from "../categories/retail-classification.ts";
import {collectAwinImages,selectAwinPrimaryImage} from "../awin/collect-images.mjs";
import {normalizeAwinAvailability} from "../awin/stock-availability.mjs";
import {privateAwinDescription} from "../awin/product-description-evidence.ts";
/** Strict private Awin feed dialect detection; never guess an unsupported schema. */
export type RawRow=Record<string,string>;
export type Format="awin-csv"|"google-retail";
const ownPublisher="3135746";
// Service and contract feeds require a separate rights, term, pricing and category adapter.
const serviceAdvertisers=new Set(["3496","23296","25022","36276","37738","115559","118401","128157","126889","12213","30943","86971","104675","121428"]);
const specialistTyreAdvertisers=new Set(["12715","15236"]);
const serviceFeeds=new Set(["97136","97090"]);
const get=(r:RawRow,...keys:string[])=>keys.map(k=>(r[k]??"").trim()).find(Boolean)??"";
const safeHttps=(value:string)=>{try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&u.href.length<=2048?u.href:null;}catch{return null;}};
function ownTracking(value:string,merchant:string){
 const text=safeHttps(value);if(!text)return false;
 const u=new URL(text);
 if(!["awin1.com","www.awin1.com"].includes(u.hostname))return false;
 return u.pathname==="/pclick.php"&&u.searchParams.get("m")===merchant&&u.searchParams.get("a")===ownPublisher&&Boolean(u.searchParams.get("p"))
  ||u.pathname==="/cread.php"&&u.searchParams.get("awinmid")===merchant&&u.searchParams.get("awinaffid")===ownPublisher;
}
export function identifyFormat(header:string[]):Format{
 if(header.length>120||header.length<5||new Set(header).size!==header.length)throw Error("Duplicate or invalid column names");
 const h=new Set(header);
 if(["merchant_id","merchant_product_id","product_name","search_price","currency"].every(k=>h.has(k)))return "awin-csv";
 if(["advertiser_id","id","title","price","availability","aw_deep_link"].every(k=>h.has(k)))return "google-retail";
 throw Error("Unsupported feed format: expected an Awin CSV or Awin Google-retail CSV with an explicit advertiser ID. No columns were guessed.");
}
function parsePrice(s:string,format:Format,currencyField:string){
 const match=format==="google-retail"?s.match(/^([0-9]+(?:\.[0-9]{1,2})?)\s+([A-Za-z]{3})$/):s.match(/^([0-9]+(?:\.[0-9]{1,2})?)$/);
 const currency=format==="google-retail"?(match?.[2].toUpperCase()??""):currencyField.toUpperCase();
 const amount=match?Number(match[1]):NaN;
 return {currency,price:Number.isFinite(amount)&&amount>0&&amount<10000000?amount.toFixed(2):null};
}
export function prepareGeneralBatch(merchant:string,feedId:string,header:string[],rows:string[][]){
 if(!/^\d{1,9}$/.test(merchant)||!/^[A-Za-z0-9_-]{1,30}$/.test(feedId))throw Error("Invalid advertiser/feed ID");
 if(rows.length<1||rows.length>250)throw Error("Batch must contain 1–250 rows");
 const format=identifyFormat(header);
 const seen=new Set<string>();
 return rows.map(values=>{
  if(values.length!==header.length||values.some(x=>x.length>10000))throw Error("Malformed column count/field size");
  const r=Object.fromEntries(header.map((h,i)=>[h,values[i]])) as RawRow;
  const rowMerchant=get(r,format==="google-retail"?"advertiser_id":"merchant_id");
  if(rowMerchant!==merchant)throw Error("Cross-advertiser row detected; import refused");
  if(get(r,"data_feed_id")&&get(r,"data_feed_id")!==feedId)throw Error("Cross-feed row detected; import refused");
  const productId=get(r,format==="google-retail"?"id":"merchant_product_id");
  if(!productId||productId.length>250)throw Error("Missing or invalid product identity within batch");
  if(seen.has(productId))throw Error("Duplicate merchant product ID within batch");
  seen.add(productId);
  const title=get(r,format==="google-retail"?"title":"product_name").slice(0,500);
  const {currency,price}=parsePrice(get(r,format==="google-retail"?"price":"search_price"),format,get(r,"currency"));
  const tracking=get(r,"aw_deep_link"),verified=ownTracking(tracking,merchant);
  // Missing stock is UNKNOWN, never silently assumed in stock.
  const observedAvailability=normalizeAwinAvailability(r,format);
  const availability=observedAvailability.value;
  const reasons:string[]=[];
  const serviceOrContract=serviceAdvertisers.has(merchant)||serviceFeeds.has(feedId);
  const specialistTyre=specialistTyreAdvertisers.has(merchant);
  if(specialistTyre)reasons.push("specialist_tyre_adapter_required");
  if(serviceOrContract)reasons.push("service_contract_adapter_pending");
  if(!title)reasons.push("missing_title");
  if(!price)reasons.push("invalid_or_zero_price");
  if(currency!=="GBP")reasons.push("unexpected_currency");
  if(!verified)reasons.push("tracking_link_unverified");
  if(["out of stock","unavailable","out_of_stock","0","no","false"].includes(availability.toLowerCase()))reasons.push("out_of_stock");
  if(title.toLowerCase().includes("shipping protection"))reasons.push("non_product_shipping_protection");
  const brand=get(r,format==="google-retail"?"brand":"brand_name");
  const category=get(r,format==="google-retail"?"product_type":"category_name","google_product_category");
  const images=collectAwinImages(r,feedId);
  const image=selectAwinPrimaryImage(images)?.url??null;
  const ean=get(r,"ean","gtin"),mpn=get(r,"mpn"),model=get(r,"model_number","product_model");
  return {
   merchant_id:merchant,merchant_product_id:productId,
   awin_product_id:get(r,"aw_product_id").slice(0,250),
   title,price,currency,brand:brand.slice(0,250),category:category.slice(0,500),
   status:reasons.length?"excluded":"review",reasons,image_url:image,
   metadata:{
    source_format:format,feed_id:feedId,
    // Private feed prose: not cleared for customer display until separately licensed
    // and freshly digest-rechecked by the exact-source canonical bridge.
    source_description:privateAwinDescription(r),
    // Allowlisted factual source fields only; no feed URLs or credentials.
    source_catalogue_fields:Object.fromEntries([
     "product_short_description","product_type","merchant_category","merchant_product_category_path",
     "google_product_category","colour","color","size","material","pattern","gender","age_group",
     "item_group_id","condition","product_model","model_number","ean","gtin","product_GTIN","mpn","upc",
     "rrp_price","store_price","sale_price","sale_price_effective_date","saving","savings_percent",
     "delivery_cost","delivery_time","shipping","unit_pricing_measure","unit_pricing_base_measure",
     "product_detail","product_highlight","stock_quantity","valid_from","valid_to"
    ].filter(key=>get(r,key)).map(key=>[key,get(r,key)])),
    // Supplier claims remain private evidence, not an automatic sale or delivery claim.
    source_description_rights_confirmed:false,
    source_description_verified_digest:null,
    manufacturer_brand:brand.slice(0,250)||null,manufacturer_brand_source:"retailer_supplied_unverified",
    merchant_category_path:get(r,"merchant_product_category_path","product_type")||null,
    availability:availability||null,availability_source:observedAvailability.source,
    model:model||null,ean:ean||null,mpn:mpn||null,
    gtin:get(r,"product_GTIN","gtin")||null,
    source_updated_at:get(r,"last_updated")||null,
    tracking_link_verified:verified,tracking_link_present:Boolean(tracking),
    // Retain ONLY a validated own-publisher Awin PRODUCT deep link for a later
    // canonical offer bridge; never store signed feed-download credentials.
    verified_awin_deep_link:verified?safeHttps(tracking):null,
    image_present:Boolean(image),source_image_rights_confirmed:false,
    // Private provenance only: never inferred to permit public display.
    supplied_image_gallery:images,
    image_usage_status:"awaiting_advertiser_terms_verification",
    canonical_category_approved:false,category_classification_status:"needs_review",
    suggested_catalogue_classification:serviceOrContract||specialistTyre?null:classifyRetailProduct({category,path:get(r,"merchant_product_category_path","product_type"),title}),
    permission_status:"unverified",price_observation_kind:"private_import",
    listing_kind:serviceOrContract?"service_or_contract":specialistTyre?"specialist_tyre":"physical_product",
    product_type_hint:format==="google-retail"?"google-retail":"awin-general"
   }
  };
 });
}
