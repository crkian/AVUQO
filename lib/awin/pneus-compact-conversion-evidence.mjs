/** Private conversion eligibility only, never a publication authorisation.
 * Preserve excluded and unresolved evidence by reference to immutable archive.
 */
function tracking(link){
 try{
  const u=new URL(link);
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||!["awin1.com","www.awin1.com"].includes(u.hostname)||link.length>2048)return false;
  const exact=(key,value)=>u.searchParams.getAll(key).length===1&&u.searchParams.get(key)===value;
  if(u.pathname==="/pclick.php")return exact("m","15236")&&exact("a","3135746")&&u.searchParams.getAll("p").length===1&&Boolean(u.searchParams.get("p"))&&!u.searchParams.has("awinmid")&&!u.searchParams.has("awinaffid");
  return u.pathname==="/cread.php"&&exact("awinmid","15236")&&exact("awinaffid","3135746")&&!u.searchParams.has("m")&&!u.searchParams.has("a");
 }catch{return false;}
}
export function assessPneusCompactEvidence({manifest,row,now=Date.now()}){
 const p=row?.payload,m=p?.metadata,sku=row?.sku;
 if(typeof manifest?.digest!=="string"||!(/^[a-f0-9]{64}$/).test(manifest.digest)||manifest.version!=="gbp_v2"||manifest.sealed!==true||
 typeof sku!=="string"||!sku||sku.length>250||sku!==sku.trim()||p?.merchant_product_id!==sku||p.merchant_id!=="15236"||m?.feed_id!=="26513"||
 m.release_approved!==false||m.tyre_fitment_verified!==false||m.source_image_rights_confirmed!==false||m.source_description_rights_confirmed!==false||
 !["review","excluded"].includes(p.status))throw Error("invalid_pneus_conversion_evidence");
 const reasons=[];
 const observed=Date.parse(manifest.observed_at);
 if(!Number.isFinite(now)||!Number.isFinite(observed)||observed>now+120000||observed<now-7200000)reasons.push("fresh_observation_required");
 if(p.status!=="review")reasons.push("source_excluded");
 if(p.currency!=="GBP"||m.source_currency_explicit!==true||m.currency_source!=="feed_column")reasons.push("explicit_currency_evidence_required");
 const price=typeof p.price==="number"?String(p.price):p.price;
 if(typeof price!=="string"||!(/^[0-9]+(?:\.[0-9]{1,2})?$/).test(price)||Number(price)<=0||Number(price)>100000)reasons.push("invalid_unit_price");
 if(typeof p.title!=="string"||!p.title.trim()||p.title.length>500)reasons.push("invalid_title");
 if(m.listing_kind!=="physical_product")reasons.push("physical_product_required");
 if(!["in_stock","available","low_stock"].includes(m.availability))reasons.push("availability_unconfirmed");
 if(m.tracking_link_verified!==true||typeof m.verified_awin_deep_link!=="string"||!tracking(m.verified_awin_deep_link))reasons.push("tracking_link_unverified");
 return {digest:manifest.digest,version:manifest.version,sku,disposition:reasons.length?"held":"private_candidate",reasons,publication_approved:false};
}
