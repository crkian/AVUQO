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
