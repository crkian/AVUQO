import {createHash} from "node:crypto";
// Server-only candidate. No public URL, overwrite, delete or bucket creation.
// Dedicated bucket must be explicitly provisioned and audited before use.
export const COMPACT_ARCHIVE_BUCKET="avuqo-lean-private-archives";
export function createCompactPrivateStorage(storage,scope){
 if(!storage||typeof storage.getBucket!=="function"||typeof storage.from!=="function"||
 !scope||typeof scope.sourceId!=="string"||!/^[A-Za-z0-9_-]{1,100}$/.test(scope.sourceId)||
 typeof scope.merchant!=="string"||!/^\d{1,12}$/.test(scope.merchant)||
 typeof scope.feed!=="string"||!/^[A-Za-z0-9_-]{1,30}$/.test(scope.feed))throw Error("compact_storage_configuration_invalid");
 const prefix="lean-ingestion-v1/"+scope.sourceId+"/"+scope.merchant+"/"+scope.feed+"/";
 const limit=6_000_000; // standard-upload candidate only; larger objects require resumable transport
 function validate(key){
  if(typeof key!=="string"||!key.startsWith(prefix)||! /^(?:raw\/[a-f0-9]{64}\.bin|[a-f0-9]{64}\.ndjson)$/.test(key.slice(prefix.length)))throw Error("compact_storage_key_invalid");
 }
 async function bucket(){
  const {data,error}=await storage.getBucket(COMPACT_ARCHIVE_BUCKET);
  if(error||!data||data.id!==COMPACT_ARCHIVE_BUCKET||data.public!==false)throw Error("compact_storage_bucket_not_private");
  return storage.from(COMPACT_ARCHIVE_BUCKET);
 }
 return Object.freeze({
  async createIfAbsent(key,bytes){
   validate(key);
   if(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>limit)throw Error("compact_storage_size_limit");
   if(createHash("sha256").update(bytes).digest("hex")!==key.slice(-((key.endsWith(".bin")?4:7)+64),key.endsWith(".bin")?-4:-7))throw Error("compact_storage_digest_mismatch");
   const b=await bucket();
   const {data,error}=await b.upload(key,Buffer.from(bytes),{upsert:false,contentType:key.endsWith(".bin")?"application/octet-stream":"application/x-ndjson"});
   if(error){
    const status=String(error.statusCode??error.status??"");
    if((status==="409"||status==="400")&&(error.error==="Duplicate"||error.message==="Asset already exists"||status==="409"))return "exists";
    throw Error("compact_storage_upload_failed");
   }
   if(!data||data.path!==key)throw Error("compact_storage_receipt_invalid");
   return "created";
  },
  async read(key,maxBytes){
   validate(key);
   if(!Number.isSafeInteger(maxBytes)||maxBytes<1)throw Error("compact_storage_size_limit");
   const b=await bucket();
   const {data,error}=await b.download(key,{}, {cache:"no-store"});
   if(error||!data||typeof data.arrayBuffer!=="function")throw Error("compact_storage_read_failed");
   if(!Number.isSafeInteger(data.size)||data.size<1||data.size>Math.min(maxBytes,limit))throw Error("compact_storage_size_limit");
   const bytes=new Uint8Array(await data.arrayBuffer());
   if(bytes.byteLength!==data.size)throw Error("compact_storage_read_failed");
   return bytes;
  }
 });
}
