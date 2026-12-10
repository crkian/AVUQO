/** Private assessment worker. No publication or canonical conversion claims.
 * Inject trusted database transport; assessment and checkpoint commit must be atomic.
 */
import {advancePneusCompactConversion} from "./pneus-compact-conversion-step.mjs";
import {assessPneusCompactEvidence} from "./pneus-compact-conversion-evidence.mjs";

export async function runPneusCompactPrivateAssessment({transport,limit=100,now=Date.now()}){
 if(!transport||typeof transport.next!=="function"||typeof transport.readPage!=="function"||typeof transport.commitAssessments!=="function")throw Error("invalid_private_assessment_transport");
 const work=await transport.next();
 if(work===null)return {status:"no_private_assessment_work",processed:0,held:0,private_candidates:0,no_direct_publication:true};
 let counts=null;
 const result=await advancePneusCompactConversion({
  manifest:work.manifest,checkpoint:work.checkpoint,limit,
  readPage:args=>transport.readPage(args),
  commitPage:async({previous,next,rows})=>{
   const assessments=rows.map(row=>assessPneusCompactEvidence({manifest:work.manifest,row,now}));
   const held=assessments.filter(a=>a.disposition==="held").length;
   const receipt=await transport.commitAssessments({previous,assessments});
   if(receipt?.status==="committed"){
    if(receipt.held!==held||receipt.private_candidates!==rows.length-held||receipt.revision!==next.revision||receipt.processed!==next.processed||receipt.after!==next.after)throw Error("private_assessment_receipt_mismatch");
    counts={processed:rows.length,held,private_candidates:rows.length-held};
   }
   return receipt;
  }
 });
 return {status:result.status,...(counts??{processed:0,held:0,private_candidates:0}),no_direct_publication:true};
}
