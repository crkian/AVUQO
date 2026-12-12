// Only used by the existing eBay deletion receiver. Never logs body contents.
export async function readDeletionBody(request, limit=16384){
 const declared=request.headers.get('content-length');
 if(declared!==null && (!/^\d+$/.test(declared)||!Number.isSafeInteger(Number(declared)))) return {status:400};
 if(declared!==null && Number(declared)>limit)return {status:413};
 if(!request.body)return {status:400};
 const reader=request.body.getReader();
 const decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,body='',finished=false;
 try{
  for(;;){const {done,value}=await reader.read();if(done){finished=true;break;}
   bytes+=value.byteLength;if(bytes>limit)return {status:413};
   body+=decoder.decode(value,{stream:true});
  }
  if(declared!==null&&Number(declared)!==bytes)return {status:400};
  body+=decoder.decode();return {status:200,payload:JSON.parse(body)};
 }catch{return {status:400};}finally{if(!finished){void reader.cancel().catch(()=>{});}reader.releaseLock();}
}
