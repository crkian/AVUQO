import {compareCompactLifecycle} from "./compact-lifecycle-cost.mjs";
// Pure decision helper, not a deletion API. Evidence must be obtained by a
// trusted server-side audit; caller-supplied booleans are not authorization.
export function assessCompactPilot(e){
 const blockers=[];
 const positive=n=>Number.isSafeInteger(n)&&n>0;
 const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 if(!e||typeof e!=="object")return {eligible:false,blockers:["missing_evidence"],retention_authorized:false};
 if(typeof e.scope!=="string"||!e.scope||!digest(e.archiveDigest)||!digest(e.normalizedDigest))blockers.push("manifest_unverified");
 if(!positive(e.expectedRows)||e.recoveredRows!==e.expectedRows||e.reconstructionMismatches!==0)blockers.push("reconstruction_unverified");
 if(!positive(e.legacyPhysicalBytes)||!positive(e.compactPhysicalBytes)||e.compactPhysicalBytes>e.legacyPhysicalBytes*0.9)blockers.push("physical_savings_below_threshold");
 if(e.sameCohort!==true||e.productionRepresentative!==true||e.includesIndexesAndToast!==true)blockers.push("physical_benchmark_incomplete");
 try{
  if(e.lifecycle?.legacyDatabaseBytes!==e.legacyPhysicalBytes||e.lifecycle?.compactDatabaseBytes!==e.compactPhysicalBytes)throw Error("lifecycle_database_mismatch");
  if(!compareCompactLifecycle(e.lifecycle).meetsProvisionalThreshold)blockers.push("lifecycle_savings_below_threshold");
 }catch{blockers.push("lifecycle_evidence_incomplete");}
 for(const [field,reason] of [["sourceAuthorized","source_unverified"],["archiveVerified","archive_unverified"],["independentRestoreVerified","restore_unverified"],["dependencyAuditPassed","dependencies_unverified"],["emergencyStopClear","emergency_stop"],["writerIsolationVerified","writer_isolation_unverified"]])if(e[field]!==true)blockers.push(reason);
 return {eligible:blockers.length===0,blockers,retention_authorized:false,production_write_authorized:false};
}
