import {exactTyreIdentity,canonicalTyreGtin,reconcileTyreIdentity} from "./exact-identity.ts";
import type {ExactTyreEvidence} from "./exact-identity.ts";

/** Private persistence input only. Never grants offer publication or fitment. */
export type ReviewedSupplierTyre={
 advertiserId:string;feedId:string;sku:string;digest:string;
 evidence:ExactTyreEvidence;gtin?:string|null;
};
export type MasterTyreCandidate={
 identityKey:string;gtin:string|null;evidence:ExactTyreEvidence;
 source:{advertiserId:string;feedId:string;sku:string;digest:string};
};
export function prepareMasterTyre(row:ReviewedSupplierTyre):MasterTyreCandidate|null{
 if(!row||!["12715:93988","15236:26513"].includes(row.advertiserId+":"+row.feedId))return null;
 if(typeof row.sku!=="string"||!row.sku.trim()||row.sku.length>256||typeof row.digest!=="string"||!/^[a-f0-9]{64}$/.test(row.digest))return null;
 const identityKey=exactTyreIdentity(row.evidence);
 const gtin=canonicalTyreGtin(row.gtin);
 if(!identityKey||(!gtin&&row.gtin!=null&&row.gtin!==""))return null;
 return {identityKey,gtin,evidence:row.evidence,source:{advertiserId:row.advertiserId,feedId:row.feedId,sku:row.sku,digest:row.digest}};
}
/** Existing identities must be consulted by both technical key and GTIN before a transaction writes. */
export function masterCandidateCompatible(a:MasterTyreCandidate,b:MasterTyreCandidate):boolean{
 return a.identityKey===b.identityKey&&reconcileTyreIdentity(a.evidence,b.evidence,a.gtin,b.gtin)==="exact_candidate";
}

/** All three lookups must run in the same database transaction.
 * The storage adapter must serialize conflicting identity/GTIN/source writes,
 * enforce uniqueness, and roll back on failure. No public offer is created.
 */
export type MasterTyreRecord={id:string;identityKey:string;gtin:string|null};
export type MasterTyreTransaction={
 findByIdentity(key:string):Promise<MasterTyreRecord|null>;
 findByGtin(gtin:string):Promise<MasterTyreRecord|null>;
 findBySource(source:MasterTyreCandidate["source"]):Promise<MasterTyreRecord|null>;
 insertMaster(candidate:MasterTyreCandidate):Promise<MasterTyreRecord>;
 attachGtin(masterId:string,gtin:string):Promise<void>;
 attachSource(masterId:string,source:MasterTyreCandidate["source"]):Promise<void>;
};
export async function persistReviewedMasterTyre(row:ReviewedSupplierTyre,tx:MasterTyreTransaction):Promise<{status:"linked";masterId:string}|{status:"needs_review"}>{
 const candidate=prepareMasterTyre(row);
 if(!candidate)return {status:"needs_review"};
 const identity=await tx.findByIdentity(candidate.identityKey);
 const barcode=candidate.gtin?await tx.findByGtin(candidate.gtin):null;
 const source=await tx.findBySource(candidate.source);
 const found=[identity,barcode,source].filter((v):v is MasterTyreRecord=>v!==null);
 if(found.some(v=>v.identityKey!==candidate.identityKey||(v.gtin&&candidate.gtin&&v.gtin!==candidate.gtin)))return {status:"needs_review"};
 if(new Set(found.map(v=>v.id)).size>1)return {status:"needs_review"};
 const master=found[0]??await tx.insertMaster(candidate);
 if(master.identityKey!==candidate.identityKey||(master.gtin&&candidate.gtin&&master.gtin!==candidate.gtin))throw new Error("Master tyre transaction identity mismatch");
 if(candidate.gtin&&!master.gtin)await tx.attachGtin(master.id,candidate.gtin);
 await tx.attachSource(master.id,candidate.source);
 return {status:"linked",masterId:master.id};
}
