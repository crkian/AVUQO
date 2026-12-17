import test from "node:test";
import assert from "node:assert/strict";
import {exactTyreIdentity,compareExactTyreIdentity,canonicalTyreGtin,reconcileTyreIdentity} from "../lib/tyres/exact-identity.ts";
const base={brand:"Michelin",model:"Pilot Sport 4",width:205,profile:55,rim:16,load:"91",speed:"V",season:"summer",construction:"radial",xl:false,runFlat:false,oe:[],suffix:"",verified:true};
test("reviewed equivalent evidence yields stable candidate identity",()=>{
 assert.equal(compareExactTyreIdentity(base,{...base,brand:" MICHELIN ",model:"pilot sport 4"}),"exact_candidate");
 assert.equal(exactTyreIdentity({...base,oe:["MO","AO"]}),exactTyreIdentity({...base,oe:["AO","MO"]}));
});
test("technical variant differences cannot be merged",()=>{
 for(const change of [{width:215},{profile:60},{rim:17},{load:"94"},{speed:"W"},{season:"winter"},{construction:"bias"},{xl:true},{runFlat:true},{oe:["MO"]},{suffix:"S"},{model:"Pilot Sport 5"}])
  assert.equal(compareExactTyreIdentity(base,{...base,...change}),"different_variant",JSON.stringify(change));
});
test("unknown or invalid technical evidence fails closed",()=>{
 for(const change of [{verified:false},{brand:""},{load:"999"},{speed:"ZZ"},{season:null},{construction:""},{xl:null},{runFlat:null},{oe:null},{suffix:null}])
  assert.equal(compareExactTyreIdentity(base,{...base,...change}),"needs_review",JSON.stringify(change));
});

test("GTIN checksum, padding and invalid evidence",()=>{
 assert.equal(canonicalTyreGtin("4006381333931"),"04006381333931");
 assert.equal(canonicalTyreGtin("04006381333931"),"04006381333931");
 assert.equal(canonicalTyreGtin("036000291452"),"00036000291452");
 assert.equal(canonicalTyreGtin("96385074"),"00000096385074");
 for(const invalid of ["4006381333932","00000000","123","400638133393X",4006381333931,null])assert.equal(canonicalTyreGtin(invalid),null);
});
test("GTIN agreement cannot override variant conflict or unknown fields",()=>{
 const gtin="4006381333931";
 assert.equal(reconcileTyreIdentity(base,base,gtin,"04006381333931"),"exact_candidate");
 assert.equal(reconcileTyreIdentity(base,{...base,xl:true},gtin,gtin),"needs_review");
 assert.equal(reconcileTyreIdentity(base,{...base,runFlat:null},gtin,gtin),"needs_review");
 assert.equal(reconcileTyreIdentity(base,base,gtin,"036000291452"),"needs_review");
 assert.equal(reconcileTyreIdentity(base,base,"invalid",null),"needs_review");
 assert.equal(reconcileTyreIdentity(base,base,null,null),"exact_candidate");
 assert.equal(reconcileTyreIdentity(base,{...base,width:215},null,null),"different_variant");
});

import {prepareMasterTyre,masterCandidateCompatible,persistReviewedMasterTyre} from "../lib/tyres/master-catalogue.ts";
const supplier={advertiserId:"12715",feedId:"93988",sku:"sample-1",digest:"a".repeat(64),evidence:base,gtin:"4006381333931"};
test("master candidate retains independent digest-bound source identity",()=>{
 const a=prepareMasterTyre(supplier);
 const b=prepareMasterTyre({...supplier,advertiserId:"15236",feedId:"26513",sku:"sample-2",digest:"b".repeat(64)});
 assert.ok(a&&b);
 assert.equal(a.identityKey,b.identityKey);
 assert.equal(masterCandidateCompatible(a,b),true);
 assert.notDeepEqual(a.source,b.source);
 assert.equal(a.gtin,"04006381333931");
});
test("master preparation rejects invalid source bindings and technical evidence",()=>{
 for(const change of [{advertiserId:"15236"},{feedId:"26513"},{sku:" "},{digest:"bad"},{gtin:"invalid"},{evidence:{...base,verified:false}},{evidence:{...base,runFlat:null}}])assert.equal(prepareMasterTyre({...supplier,...change}),null);
});
test("master compatibility rejects technical and identifier conflicts",()=>{
 const a=prepareMasterTyre(supplier);
 assert.equal(masterCandidateCompatible(a,prepareMasterTyre({...supplier,evidence:{...base,xl:true}})),false);
 assert.equal(masterCandidateCompatible(a,prepareMasterTyre({...supplier,gtin:"036000291452"})),false);
});

function mockMasterTransaction(initial=[]){
 const records=new Map(initial.map(r=>[r.id,{...r}]));
 const sources=new Map();
 const calls=[];
 const sourceKey=s=>JSON.stringify([s.advertiserId,s.feedId,s.sku]);
 const tx={
  async findByIdentity(key){return [...records.values()].find(r=>r.identityKey===key)??null;},
  async findByGtin(gtin){return [...records.values()].find(r=>r.gtin===gtin)??null;},
  async findBySource(source){return records.get(sources.get(sourceKey(source)))??null;},
  async insertMaster(candidate){calls.push("insert");const r={id:"master-"+(records.size+1),identityKey:candidate.identityKey,gtin:candidate.gtin};records.set(r.id,r);return r;},
  async attachGtin(id,gtin){calls.push("gtin");records.get(id).gtin=gtin;},
  async attachSource(id,source){calls.push("source");sources.set(sourceKey(source),id);}
 };
 return {tx,records,sources,calls};
}
test("master persistence reuses one identity across retailers and repeated observations",async()=>{
 const m=mockMasterTransaction();
 const first=await persistReviewedMasterTyre(supplier,m.tx);
 const second=await persistReviewedMasterTyre({...supplier,advertiserId:"15236",feedId:"26513",sku:"sample-2"},m.tx);
 const repeat=await persistReviewedMasterTyre({...supplier,digest:"c".repeat(64)},m.tx);
 assert.equal(first.status,"linked");
 assert.deepEqual(first,second);
 assert.deepEqual(first,repeat);
 assert.equal(m.records.size,1);
 assert.equal(m.sources.size,2);
 assert.equal(m.calls.filter(c=>c==="insert").length,1);
});
test("conflicting technical, GTIN and reused supplier SKU evidence performs no writes",async()=>{
 const m=mockMasterTransaction();
 await persistReviewedMasterTyre(supplier,m.tx);
 m.calls.length=0;
 for(const row of [
  {...supplier,sku:"different",evidence:{...base,xl:true}},
  {...supplier,sku:"different",gtin:"036000291452"},
  {...supplier,digest:"c".repeat(64),gtin:null,evidence:{...base,xl:true}},
  {...supplier,evidence:{...base,verified:false}}
 ])assert.deepEqual(await persistReviewedMasterTyre(row,m.tx),{status:"needs_review"});
 assert.deepEqual(m.calls,[]);
});
test("missing GTIN can be enriched without creating a second master",async()=>{
 const m=mockMasterTransaction();
 const first=await persistReviewedMasterTyre({...supplier,gtin:null},m.tx);
 const second=await persistReviewedMasterTyre(supplier,m.tx);
 assert.deepEqual(first,second);
 assert.equal(m.records.size,1);
 assert.equal(m.records.get(first.masterId).gtin,"04006381333931");
 assert.equal(m.calls.filter(c=>c==="gtin").length,1);
});
test("split identity and barcode records cannot be silently consolidated",async()=>{
 const key=prepareMasterTyre(supplier).identityKey;
 const m=mockMasterTransaction([{id:"a",identityKey:key,gtin:null},{id:"b",identityKey:key,gtin:"04006381333931"}]);
 assert.deepEqual(await persistReviewedMasterTyre(supplier,m.tx),{status:"needs_review"});
 assert.deepEqual(m.calls,[]);
});

import {bindMasterEvidence} from "../lib/tyres/master-evidence-binding.ts";
function evidenceReader(receiptChange={},reviewChange={}){
 const c=prepareMasterTyre(supplier);
 const source={importId:"import-1",...c.source};
 return {
  async readReceipt(...args){assert.deepEqual(args,[source.importId,source.advertiserId,source.feedId,source.sku,source.digest]);return {...source,completed:true,authenticated:true,...receiptChange};},
  async readReview(){return {...source,identityKey:c.identityKey,gtin:c.gtin,approved:true,reviewId:"review-1",...reviewChange};}
 };
}
test("master evidence binds exact receipt and reviewed technical variant",async()=>{
 const result=await bindMasterEvidence("import-1",supplier,evidenceReader());
 assert.equal(result.reviewId,"review-1");
 assert.equal(result.importId,"import-1");
 assert.deepEqual(result.candidate,prepareMasterTyre(supplier));
});
test("master evidence rejects stale or unauthenticated receipts and mismatched reviews",async()=>{
 for(const change of [{authenticated:false},{completed:false},{digest:"b".repeat(64)},{sku:"wrong"},{importId:"other"},{feedId:"26513"},{advertiserId:"15236"}]){
  assert.equal(await bindMasterEvidence("import-1",supplier,evidenceReader(change)),null);
 }
 for(const change of [{approved:false},{identityKey:"wrong"},{gtin:null},{reviewId:""},{digest:"b".repeat(64)},{sku:"wrong"},{importId:"other"},{feedId:"26513"},{advertiserId:"15236"}]){
  assert.equal(await bindMasterEvidence("import-1",supplier,evidenceReader({},change)),null);
 }
});
test("master evidence refuses missing receipt or review and never reads invalid input",async()=>{
 const reader=evidenceReader();
 assert.equal(await bindMasterEvidence("import-1",supplier,{...reader,readReceipt:async()=>null}),null);
 assert.equal(await bindMasterEvidence("import-1",supplier,{...reader,readReview:async()=>null}),null);
 const never={readReceipt:async()=>{throw Error("unexpected read")},readReview:async()=>{throw Error("unexpected read")}};
 assert.equal(await bindMasterEvidence("import-1",{...supplier,gtin:"bad"},never),null);
 assert.equal(await bindMasterEvidence("",supplier,never),null);
});

import {prepareTechnicalReviewDraft,TECHNICAL_FIELDS} from "../lib/tyres/master-technical-review.ts";
function technicalDraft(){
 const fieldReferences=Object.fromEntries([...TECHNICAL_FIELDS,"gtin"].map(field=>[field,{reference:"synthetic-evidence:"+field,method:"independent_technical_review"}]));
 return {importId:"import-1",row:supplier,reviewerRef:"synthetic-reviewer",fieldReferences};
}
test("receipt-bound complete technical review is only an unapproved draft",async()=>{
 const reader=evidenceReader();
 const draft=await prepareTechnicalReviewDraft(technicalDraft(),reader.readReceipt);
 assert.equal(draft.approved,false);
 assert.deepEqual(draft.candidate,prepareMasterTyre(supplier));
 assert.equal(Object.keys(draft.fieldReferences).length,14);
});
test("every technical field including negative flags and empty OE needs an explicit reference",async()=>{
 for(const field of [...TECHNICAL_FIELDS,"gtin"]){
  const input=technicalDraft();delete input.fieldReferences[field];
  assert.equal(await prepareTechnicalReviewDraft(input,async()=>{throw Error("invalid draft read");}),null,field);
 }
 const input=technicalDraft();input.fieldReferences.xl.method="inferred_from_title";
 assert.equal(await prepareTechnicalReviewDraft(input,evidenceReader().readReceipt),null);
});
test("review draft rejects unknown technical values, mismatched or incomplete receipts",async()=>{
 const input=technicalDraft();
 assert.equal(await prepareTechnicalReviewDraft({...input,row:{...supplier,evidence:{...base,runFlat:null}}},evidenceReader().readReceipt),null);
 for(const change of [{completed:false},{authenticated:false},{digest:"b".repeat(64)},{sku:"other"},{advertiserId:"15236"},{feedId:"26513"},{importId:"wrong"}]){
 assert.equal(await prepareTechnicalReviewDraft(input,evidenceReader(change).readReceipt),null);
 }
});
