// Compare actual allocated DB bytes and retained physical object bytes on the
// same cohort. Count shared objects once per scenario; no deletion authority.
export function compareCompactLifecycle(e){
 const bytes=n=>Number.isSafeInteger(n)&&n>=0;
 const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 if(!e||e.sameCohort!==true||e.inventoryComplete!==true||!bytes(e.legacyDatabaseBytes)||!bytes(e.compactDatabaseBytes)||e.legacyDatabaseBytes===0||e.compactDatabaseBytes===0||!Array.isArray(e.legacyObjects)||!Array.isArray(e.compactObjects))throw Error("lifecycle_evidence_incomplete");
 const identity=new Map();
 function total(objects){
  const seen=new Set();let sum=0;
  for(const o of objects){
   if(!o||typeof o.bucket!=="string"||!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(o.bucket)||typeof o.key!=="string"||!o.key||o.key.length>512||!digest(o.storedDigest)||!bytes(o.storedBytes)||o.storedBytes===0)throw Error("lifecycle_object_invalid");
   const id=JSON.stringify([o.bucket,o.key]);const old=identity.get(id);
   if(old&&(old.storedBytes!==o.storedBytes||old.storedDigest!==o.storedDigest))throw Error("lifecycle_object_conflict");
   identity.set(id,o);
   if(!seen.has(id)){seen.add(id);sum+=o.storedBytes;if(!bytes(sum))throw Error("lifecycle_overflow");}
  }
  return sum;
 }
 const legacyArchiveBytes=total(e.legacyObjects),compactArchiveBytes=total(e.compactObjects);
 const legacyTotal=e.legacyDatabaseBytes+legacyArchiveBytes,compactTotal=e.compactDatabaseBytes+compactArchiveBytes;
 if(!bytes(legacyTotal)||!bytes(compactTotal))throw Error("lifecycle_overflow");
 return Object.freeze({legacyArchiveBytes,compactArchiveBytes,legacyTotal,compactTotal,netSavedBytes:legacyTotal-compactTotal,reductionPercent:(legacyTotal-compactTotal)/legacyTotal*100,meetsProvisionalThreshold:compactTotal<=legacyTotal*0.9,retention_authorized:false,production_write_authorized:false});
}
