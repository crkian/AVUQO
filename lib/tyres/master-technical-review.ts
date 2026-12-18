import {prepareMasterTyre} from "./master-catalogue.ts";
import type {ReviewedSupplierTyre,MasterTyreCandidate} from "./master-catalogue.ts";
import type {SourceReceipt} from "./master-evidence-binding.ts";

/** Only a trusted technical reviewer supplies these field-level citations.
 * A supplier receipt, SKU, title, or GTIN alone cannot approve technical facts.
 * Empty OE markings and negative flags require evidence too. */
export const TECHNICAL_FIELDS=["brand","model","width","profile","rim","load","speed","season","construction","xl","runFlat","oe","suffix"] as const;
export type FieldReference={reference:string;method:"manufacturer"|"supplier_explicit"|"independent_technical_review"};
export type TechnicalReviewDraft={
 importId:string;candidate:MasterTyreCandidate;reviewerRef:string;
 fieldReferences:Record<string,FieldReference>;approved:false;
};
type ReviewInput={importId:string;row:ReviewedSupplierTyre;reviewerRef:string;fieldReferences:Record<string,FieldReference>};
type ReceiptReader=(importId:string,advertiserId:string,feedId:string,sku:string,digest:string)=>Promise<SourceReceipt|null>;
const validRef=(v:unknown):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=1000;
export async function prepareTechnicalReviewDraft(input:ReviewInput,readReceipt:ReceiptReader):Promise<TechnicalReviewDraft|null>{
 if(!input||!validRef(input.importId)||!validRef(input.reviewerRef)||!input.fieldReferences)return null;
 const c=prepareMasterTyre(input.row);
 if(!c||c.identityKey.length>1500)return null;
 const required:string[]=[...TECHNICAL_FIELDS,...(c.gtin?["gtin"]:[])];
 const refs:Record<string,FieldReference>={};
 for(const field of required){
  const ref=Object.hasOwn(input.fieldReferences,field)?input.fieldReferences[field]:null;
  if(!ref||!validRef(ref.reference)||!["manufacturer","supplier_explicit","independent_technical_review"].includes(ref.method))return null;
  refs[field]={reference:ref.reference,method:ref.method};
 }
 const s=c.source;
 const receipt=await readReceipt(input.importId,s.advertiserId,s.feedId,s.sku,s.digest);
 if(!receipt||receipt.importId!==input.importId||receipt.advertiserId!==s.advertiserId||receipt.feedId!==s.feedId||receipt.sku!==s.sku||receipt.digest!==s.digest||receipt.authenticated!==true||receipt.completed!==true)return null;
 return {importId:input.importId,candidate:c,reviewerRef:input.reviewerRef,fieldReferences:refs,approved:false};
}
