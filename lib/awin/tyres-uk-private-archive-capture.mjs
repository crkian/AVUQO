// Candidate only: caller must prove a fresh authenticated download and explicit
// archive retention rights. Do not wire to a cron until these checks are real.
import {verifyTyresUkArchive} from "./tyres-uk-archive-verification.mjs";
import {replayPrivateTyresUkArchive} from "./tyres-uk-private-archive-replay.mjs";
const BUCKET="awin-bulk-private-snapshots";
export async function capturePrivateTyresUkArchive({storage,origin,bytes,manifest,targets,sourceAllowed,retentionAllowed,fetcher=fetch}){
 const allowed=async()=>typeof sourceAllowed==="function"&&typeof retentionAllowed==="function"&&await sourceAllowed()===true&&await retentionAllowed(manifest)===true;
 if(!await allowed())throw Error("archive_retention_blocked");
 // Verify the whole feed and target payloads before any persistent operation.
 await verifyTyresUkArchive(bytes,manifest,targets);
 const gzip=bytes[0]===31&&bytes[1]===139;
 if(manifest.format!==(gzip?"csv.gz":"csv"))throw Error("archive_format_mismatch");
 const key="awin/12715/93988/"+manifest.digest+"."+manifest.format;
 const base=new URL(origin);
 if(base.protocol!=="https:"||base.username||base.password||base.port||base.pathname!=="/"||
 !/^[a-z0-9-]+\.supabase\.co$/.test(base.hostname)||base.search||base.hash)throw Error("unsafe_storage_origin");
 const {data:bucket,error:bucketError}=await storage.getBucket(BUCKET);
 if(bucketError||bucket?.id!==BUCKET||bucket.public!==false)throw Error("private_bucket_unavailable");
 if(!await allowed())throw Error("archive_retention_blocked");
 // Immutable object key, no overwrites. A duplicate is acceptable only after
 // independent signed readback verifies exact bytes and normalized evidence.
 const {error}=await storage.from(BUCKET).upload(key,Buffer.from(bytes),{
  upsert:false,contentType:gzip?"application/gzip":"text/csv",cacheControl:"0"
 });
 if(error&&String(error.statusCode)!=="409")throw Error("archive_upload_failed");
 const replay=await replayPrivateTyresUkArchive({storage,origin,manifest,targets,sourceAllowed:allowed,fetcher});
 return {digest:replay.digest,rowCount:replay.rowCount,matchedRows:replay.matches.length,
 duplicateObject:Boolean(error),privateStorageReadVerified:true,productionWriteAuthorized:false};
}
