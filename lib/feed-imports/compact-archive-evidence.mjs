import {createHash} from "node:crypto";
import {canonicalPayload} from "./compact-payload.mjs";

// Read-only verification of an independently stored, exact normalized-row
// archive. No uploading, fetching arbitrary URLs, publication or deletion.
// The trusted caller must resolve the archive manifest from its own registry.
const sha=x=>createHash("sha256").update(x).digest("hex");
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export function verifyCompactRowArchive(manifest,bytes){
 if(!manifest||typeof manifest.sourceId!=="string"||!/^[A-Za-z0-9_-]{1,100}$/.test(manifest.sourceId)||
 typeof manifest.merchant!=="string"||!/^\d{1,12}$/.test(manifest.merchant)||typeof manifest.feed!=="string"||!/^[A-Za-z0-9_-]{1,30}$/.test(manifest.feed)||
 manifest.version!=="lean-ingestion-v1"||!hex(manifest.archiveDigest)||!hex(manifest.normalizedDigest)||!Number.isSafeInteger(manifest.expectedRows)||manifest.expectedRows<1||manifest.expectedRows>25000)throw Error("compact_archive_manifest_invalid");
 const expectedKey="lean-ingestion-v1/"+manifest.sourceId+"/"+manifest.merchant+"/"+manifest.feed+"/"+manifest.archiveDigest+".ndjson";
 if(manifest.objectKey!==expectedKey||!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>64000000||sha(bytes)!==manifest.archiveDigest)throw Error("compact_archive_binding_invalid");
 const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
 if(!text.endsWith("\n"))throw Error("compact_archive_truncated");
 const rows=text.slice(0,-1).split("\n");
 if(rows.length!==manifest.expectedRows)throw Error("compact_archive_count_mismatch");
 const ids=new Set();const normalized=createHash("sha256");
 for(const line of rows){
  const row=JSON.parse(line);
  if(canonicalPayload(row)!==line||row.source_id!==manifest.sourceId||row.raw_data?.feed_id!==manifest.feed||row.normalized_data?.merchantExternalId!==manifest.merchant||typeof row.id!=="string"||!row.id||ids.has(row.id)||typeof row.run_id!=="string"||!row.run_id||typeof row.source_record_id!=="string"||!row.source_record_id)throw Error("compact_archive_row_invalid");
  ids.add(row.id);normalized.update(line+"\n");
 }
 if(normalized.digest("hex")!==manifest.normalizedDigest)throw Error("compact_archive_normalized_digest_mismatch");
 return Object.freeze({scope:"awin:"+manifest.sourceId+":"+manifest.merchant+":"+manifest.feed,version:manifest.version,archiveDigest:manifest.archiveDigest,normalizedDigest:manifest.normalizedDigest,expectedRows:rows.length,bytesVerified:bytes.byteLength,exactArchiveBytesVerified:true,private_only:true,production_write_authorized:false,retention_authorized:false});
}
