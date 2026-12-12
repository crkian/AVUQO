import {createPneusCompactCatalogueReader} from "./pneus-compact-catalogue-reader.mjs";

/** Service-side transport for private assessment only. */
export function createPneusPrivateAssessmentTransport(db){
 if(!db||typeof db.rpc!=="function")throw Error("invalid_private_assessment_client");
 async function call(name,args){
  const {data,error}=await db.rpc(name,args);
  if(error)throw Error("private_assessment_rpc_failed");
  return data;
 }
 return {
  next:async()=>call("next_pneus_private_assessment",{}),
  readPage:createPneusCompactCatalogueReader(db),
  commitAssessments:async({previous,assessments})=>call("commit_pneus_private_assessment",{
   p_digest:previous.digest,p_version:previous.version,p_revision:previous.revision,
   p_after:previous.after,p_processed:previous.processed,p_assessments:assessments
  })
 };
}
