// Server-side candidate: exact private archive retrieval, no upload or ledger writes.
import {verifyTyresUkArchive} from "./tyres-uk-archive-verification.mjs";
const BUCKET="awin-bulk-private-snapshots";
const MAX_BYTES=36*1024*1024;
export async function replayPrivateTyresUkArchive({storage,origin,manifest,targets,sourceAllowed,fetcher=fetch}){
 if(typeof sourceAllowed!=="function"||!await sourceAllowed())throw Error("source_control_blocked");
 if(manifest?.advertiserId!=="12715"||manifest.feedId!=="93988"||
 typeof manifest.digest!=="string"||! /^[a-f0-9]{64}$/.test(manifest.digest)||
 !["csv","csv.gz"].includes(manifest.format))throw Error("archive_manifest_invalid");
 const key="awin/12715/93988/"+manifest.digest+"."+manifest.format;
 const base=new URL(origin);
 if(base.protocol!=="https:"||base.username||base.password||base.port||base.pathname!=="/"||
 !/^[a-z0-9-]+\.supabase\.co$/.test(base.hostname)||base.search||base.hash)throw Error("unsafe_storage_origin");
 const {data:bucket,error:bucketError}=await storage.getBucket(BUCKET);
 if(bucketError||bucket?.id!==BUCKET||bucket.public!==false)throw Error("private_bucket_unavailable");
 const {data,error}=await storage.from(BUCKET).createSignedUrl(key,120);
 if(error||!data?.signedUrl)throw Error("archive_read_unavailable");
 const url=new URL(data.signedUrl,base);
 if(url.origin!==base.origin||url.username||url.password||
 url.pathname!=="/storage/v1/object/sign/"+BUCKET+"/"+key||
 !url.searchParams.get("token")||url.hash)throw Error("unsafe_storage_read_url");
 const response=await fetcher(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(90000)});
 if(!response.ok||!response.body)throw Error("archive_read_unavailable");
 const advertised=Number(response.headers.get("content-length")??0);
 if(advertised>MAX_BYTES)throw Error("archive_size_invalid");
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;if(size>MAX_BYTES)throw Error("archive_size_invalid");
   chunks.push(value);
  }
 }finally{await reader.cancel().catch(()=>{});}
 if(!size)throw Error("archive_read_unavailable");
 const bytes=Buffer.concat(chunks,size);
 const gzip=bytes[0]===31&&bytes[1]===139;
 if(gzip!==(manifest.format==="csv.gz"))throw Error("archive_format_mismatch");
 const verified=await verifyTyresUkArchive(bytes,manifest,targets);
 if(!await sourceAllowed())throw Error("source_control_blocked");
 return {...verified,privateStorageReadVerified:true,productionWriteAuthorized:false};
}
