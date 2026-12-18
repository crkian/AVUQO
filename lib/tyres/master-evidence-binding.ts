import {prepareMasterTyre} from "./master-catalogue.ts";
import type {ReviewedSupplierTyre,MasterTyreCandidate} from "./master-catalogue.ts";

/** Adapter contract: retrieve authoritative immutable import and review records
 * server-side, never accept these objects from a browser or feed payload.
 * A review must bind the exact observed digest AND normalized technical identity.
 */
export type SourceReceipt={
 importId:string;advertiserId:string;feedId:string;sku:string;digest:string;
 completed:boolean;authenticated:boolean;
};
export type TechnicalReview={
 importId:string;advertiserId:string;feedId:string;sku:string;digest:string;
 identityKey:string;gtin:string|null;approved:boolean;reviewId:string;
};
export type MasterEvidenceReader={
 readReceipt(importId:string,advertiserId:string,feedId:string,sku:string,digest:string):Promise<SourceReceipt|null>;
 readReview(importId:string,advertiserId:string,feedId:string,sku:string,digest:string):Promise<TechnicalReview|null>;
};
export async function bindMasterEvidence(importId:string,row:ReviewedSupplierTyre,reader:MasterEvidenceReader):Promise<{candidate:MasterTyreCandidate;importId:string;reviewId:string}|null>{
 const candidate=prepareMasterTyre(row);
 if(!candidate||typeof importId!=="string"||!importId.trim())return null;
 const s=candidate.source;
 const [receipt,review]=await Promise.all([
 reader.readReceipt(importId,s.advertiserId,s.feedId,s.sku,s.digest),
 reader.readReview(importId,s.advertiserId,s.feedId,s.sku,s.digest)
 ]);
 const same=(r:SourceReceipt|TechnicalReview)=>r.importId===importId&&r.advertiserId===s.advertiserId&&r.feedId===s.feedId&&r.sku===s.sku&&r.digest===s.digest;
 if(!receipt||!review||!same(receipt)||!same(review)||receipt.completed!==true||receipt.authenticated!==true||review.approved!==true||review.identityKey!==candidate.identityKey||review.gtin!==candidate.gtin||typeof review.reviewId!=="string"||!review.reviewId.trim())return null;
 return {candidate,importId,reviewId:review.reviewId};
}
