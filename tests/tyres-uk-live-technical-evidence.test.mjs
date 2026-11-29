import test from "node:test";
import assert from "node:assert/strict";
import {candidateTyresUkTechnicalSpecs} from "../lib/awin/tyres-uk-technical-evidence.mjs";
const row={custom_1:"205",custom_2:"55",custom_3:"16",custom_4:"91",custom_5:"V",description:"205/55 R16 91V"};
test("matching source columns produce candidates, never certification",()=>{
 const r=candidateTyresUkTechnicalSpecs(row);
 assert.equal(r.cross_checked_against_description,true);
 assert.deepEqual([r.width_mm,r.aspect_ratio,r.rim_inches,r.load_index_candidate,r.speed_rating_candidate],[205,55,16,"91","V"]);
 for(const key of ["load_index_verified","speed_rating_verified","fitment_verified","season_verified","tyre_label_verified","fitted_price_verified"])assert.equal(r[key],false);
});
test("conflicting, missing, malformed or ambiguous evidence clears candidates",()=>{
 for(const changes of [{custom_4:"92"},{custom_5:""},{custom_1:"205x"},{description:"185 R14 102/100R"},{description:"205/55 R16 91V and 225/45 R17 94W"},{description:""}]){
 const r=candidateTyresUkTechnicalSpecs({...row,...changes});
 assert.equal(r.cross_checked_against_description,false);
 for(const key of ["width_mm","aspect_ratio","rim_inches","load_index_candidate","speed_rating_candidate"])assert.equal(r[key],null);
 }
});
