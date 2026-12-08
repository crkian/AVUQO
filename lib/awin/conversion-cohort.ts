/** Treat the service RPC response as an untrusted contract. No wider feed scope. */
const PAIRS=new Set([
 "496:89987","736:48599","77952:103580","77952:109051","77952:109652","77952:119210",
 "31539:74135","45747:F1356","45747:109997","101445:F5142","101445:96428","131305:F5200","130141:F4553"
]);
export type ConversionCohort={import_id:string;advertiser:string;feed:string;digest:string;merchant_product_ids:string[]};
export function checkedConversionCohort(data:unknown,limit:number):ConversionCohort|null{
 if(!Number.isInteger(limit)||limit<1||limit>50||!Array.isArray(data)||data.length>1)throw Error("conversion_queue_contract_invalid");
 if(data.length===0)return null;
 const r=data[0];
 if(!r||typeof r!=="object"||Array.isArray(r)||
    typeof r.import_id!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(r.import_id)||
    typeof r.advertiser!=="string"||typeof r.feed!=="string"||!PAIRS.has(r.advertiser+":"+r.feed)||
    typeof r.digest!=="string"||!/^[a-f0-9]{64}$/.test(r.digest)||
    !Array.isArray(r.merchant_product_ids)||r.merchant_product_ids.length<1||r.merchant_product_ids.length>limit||
    r.merchant_product_ids.some((sku:unknown)=>typeof sku!=="string"||!sku.trim()||sku.length>250)||
    new Set(r.merchant_product_ids).size!==r.merchant_product_ids.length)throw Error("conversion_queue_contract_invalid");
 return {import_id:r.import_id,advertiser:r.advertiser,feed:r.feed,digest:r.digest,merchant_product_ids:[...r.merchant_product_ids]};
}
