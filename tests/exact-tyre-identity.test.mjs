import test from "node:test";
import assert from "node:assert/strict";
import {exactTyreIdentity,compareExactTyreIdentity} from "../lib/tyres/exact-identity.ts";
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
