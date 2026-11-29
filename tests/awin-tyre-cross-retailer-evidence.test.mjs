import test from "node:test";
import assert from "node:assert/strict";
import {comparePrivateTyreIdentities,tyreIdentity} from "../lib/awin/tyre-cross-retailer-evidence.mjs";
const row=(brand="Example",ean="4006381333931",extra={})=>({brand,metadata:{ean,...extra}});
test("exact private candidate identity is checksum, uniqueness and brand gated",()=>{
 const t=row("example","4006381333931",{tyre_size_conflict:false,tyre_size_candidate:{width_mm:205,aspect_ratio:55,rim_inches:16}});
 assert.deepEqual(comparePrivateTyreIdentities([row()],[t]),{uniqueMatches:1,brandMatches:1,brandConflicts:0,missingBrand:0,ambiguous:0,sizeCandidates:1,sizeAgreements:0,sizeConflicts:0,sizeUnavailable:1,verifiedEquivalentOffers:0});
 assert.equal(comparePrivateTyreIdentities([row(),row()],[t]).ambiguous,1);
 assert.equal(comparePrivateTyreIdentities([row("Other")],[t]).brandConflicts,1);
 assert.equal(comparePrivateTyreIdentities([row("")],[t]).missingBrand,1);
 assert.equal(tyreIdentity(row("Example","4006381333932")),null);
 assert.equal(tyreIdentity(row("Example","4006381333931",{gtin:"1234567890128"})),null);
 assert.equal(comparePrivateTyreIdentities([row()],[row("Example","4006381333931",{tyre_size_conflict:true,tyre_size_candidate:{width_mm:205,aspect_ratio:55,rim_inches:16}})]).sizeCandidates,0);
});

test("conflicting identifier rows cannot make another row appear unique",()=>{
 const bad=row("Example","4006381333931",{gtin:"1234567890128"});
 assert.equal(comparePrivateTyreIdentities([row(),bad],[row()]).ambiguous,1);
 assert.equal(comparePrivateTyreIdentities([bad],[row()]).uniqueMatches,0);
});

test("independent Pneus title sizes agree, conflict or remain unknown without authorising comparison",()=>{
 const right=row("Example","4006381333931",{tyre_size_conflict:false,tyre_size_candidate:{width_mm:205,aspect_ratio:55,rim_inches:16}});
 for(const [title,field] of [["Example 205/55 R16 91V","sizeAgreements"],["Example 225/45 R17","sizeConflicts"],["205/55 R16 or 225/45 R17","sizeUnavailable"],["Example","sizeUnavailable"]]){
  const result=comparePrivateTyreIdentities([{...row(),title}],[right]);
  assert.equal(result[field],1);assert.equal(result.verifiedEquivalentOffers,0);
 }
});
