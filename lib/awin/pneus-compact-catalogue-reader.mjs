/** Server-side compact catalogue reader. No table access or publication authority. */
export function createPneusCompactCatalogueReader(db){
 if(!db||typeof db.rpc!=="function")throw Error("invalid_compact_reader_client");
 return async function readPage({digest,version="gbp_v2",after="",limit=250}={}){
  if(typeof digest!=="string"||!(/^[a-f0-9]{64}$/).test(digest)||version!=="gbp_v2"||
   typeof after!=="string"||after.length>250||after.trim()!==after||
   !Number.isInteger(limit)||limit<1||limit>250)throw Error("invalid_compact_reader_request");
  const {data,error}=await db.rpc("pneus_compact_private_read",{p_digest:digest,p_version:version,p_after:after,p_limit:limit});
  if(error)throw Error("compact_reader_failed");
  if(!Array.isArray(data)||data.length>limit)throw Error("invalid_compact_reader_response");
  const seen=new Set();
  for(const row of data){
   const sku=row?.sku,p=row?.payload;
   if(typeof sku!=="string"||!sku||sku.length>250||sku.trim()!==sku||sku===after||seen.has(sku)||
    !p||typeof p!=="object"||Array.isArray(p)||p.merchant_product_id!==sku||p.merchant_id!=="15236"||
    p.metadata?.feed_id!=="26513"||p.metadata?.release_approved!==false||p.metadata?.tyre_fitment_verified!==false||
    p.metadata?.source_image_rights_confirmed!==false||p.metadata?.source_description_rights_confirmed!==false||
    !["review","excluded"].includes(p.status)||(p.status==="review"&&p.currency!=="GBP"))
    throw Error("invalid_compact_reader_row");
   seen.add(sku);
  }
  return {rows:data,nextAfter:data.length===limit?data[data.length-1].sku:null};
 };
}
