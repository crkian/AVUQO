import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import {canonicalPayload} from "./compact-payload.mjs";
import {verifyCompactRowArchive} from "./compact-archive-evidence.mjs";

// Private rehearsal only. Adapters must be trusted server implementations.
// No remote URLs, overwrite, registry writes, deletion or publication.
const hash=b=>createHash("sha256").update(b).digest("hex");
const maxBytes=64_000_000;
const maxRows=25_000;
const token=(v,re)=>typeof v==="string"&&re.test(v);
export async function stageCompactArchive({sourceId,merchant,feed,rawBytes,expectedRows,normalize,authorize,store,existingPneusArchive}){
 if(!token(sourceId,/^[A-Za-z0-9_-]{1,100}$/)||!token(merchant,/^\d{1,12}$/)||!token(feed,/^[A-Za-z0-9_-]{1,30}$/)||!(rawBytes instanceof Uint8Array)||rawBytes.byteLength<1||rawBytes.byteLength>maxBytes||!Number.isSafeInteger(expectedRows)||expectedRows<1||expectedRows>maxRows||typeof normalize!=="function"||typeof authorize!=="function"||typeof store?.createIfAbsent!=="function"||typeof store?.read!=="function")throw Error("compact_stage_input_invalid");
 const scope=Object.freeze({sourceId,merchant,feed,version:"lean-ingestion-v1"});
 const raw=Buffer.from(rawBytes);
 const rawDigest=hash(raw);
 const gate=async()=>{if(await authorize(scope)!==true)throw Error("compact_stage_authorization_denied");};
 await gate();
 const lines=[];let size=0;
 // The selected trusted normalizer must derive rows from the supplied bytes.
 // Copy prevents accidental mutation of the original archive.
 for await(const row of await normalize(Buffer.from(raw),scope)){
  if(lines.length>=expectedRows)throw Error("compact_stage_count_mismatch");
  const line=canonicalPayload(row)+"\n";size+=Buffer.byteLength(line);
  if(size>maxBytes)throw Error("compact_stage_size_limit");
  lines.push(line);
 }
 if(lines.length!==expectedRows)throw Error("compact_stage_count_mismatch");
 const bytes=Buffer.from(lines.join(""));
 const normalizedDigest=hash(bytes);
 const prefix=scope.version+"/"+sourceId+"/"+merchant+"/"+feed+"/";
 // Existing Pneus objects are indexed by SHA256 of the expanded feed.
 // Only the exact known specialist scope may reuse this legacy bucket/path.
 const reuse=existingPneusArchive!==undefined;
 if(reuse&&(merchant!=="15236"||feed!=="26513"||typeof existingPneusArchive?.read!=="function"))throw Error("compact_existing_archive_scope_invalid");
 const rawBucket=reuse?"awin-bulk-private-snapshots":"avuqo-lean-private-archives";
 const rawObjectKey=reuse?"pneus-online/15236/26513/"+rawDigest+".csv.gz":prefix+"raw/"+rawDigest+".bin";
 const objectKey=prefix+normalizedDigest+".ndjson";
 const manifest=Object.freeze({...scope,archiveDigest:normalizedDigest,normalizedDigest,expectedRows,objectKey});
 verifyCompactRowArchive(manifest,bytes);
 const put=async(key,data,digest)=>{
  await gate();
  const status=await store.createIfAbsent(key,Buffer.from(data));
  if(status!=="created"&&status!=="exists")throw Error("compact_stage_store_failed");
  const received=await store.read(key,maxBytes);
  if(!(received instanceof Uint8Array)||received.byteLength!==data.byteLength||received.byteLength>maxBytes||hash(received)!==digest)throw Error("compact_stage_readback_mismatch");
  return Buffer.from(received);
 };
 let rawStoredBytes=raw.byteLength,rawStoredDigest=rawDigest;
 if(reuse){
  await gate();
  const compressed=await existingPneusArchive.read(rawObjectKey,maxBytes);
  if(!(compressed instanceof Uint8Array)||compressed.byteLength<2||compressed.byteLength>maxBytes)throw Error("compact_existing_archive_invalid");
  let expanded;
  try{expanded=gunzipSync(compressed,{maxOutputLength:maxBytes});}catch{throw Error("compact_existing_archive_invalid");}
  if(expanded.byteLength!==raw.byteLength||hash(expanded)!==rawDigest)throw Error("compact_existing_archive_digest_mismatch");
  rawStoredBytes=compressed.byteLength;rawStoredDigest=hash(compressed);
 }else await put(rawObjectKey,raw,rawDigest);
 const readback=await put(objectKey,bytes,normalizedDigest);
 const verified=verifyCompactRowArchive(manifest,readback);
 await gate();
 return Object.freeze({...verified,rawDigest,rawBucket,rawObjectKey,rawStoredBytes,rawStoredDigest,rawArchiveReused:reuse,normalizedObjectKey:objectKey,rawBytesVerified:raw.byteLength,registryRegistered:false,production_write_authorized:false,retention_authorized:false});
}
