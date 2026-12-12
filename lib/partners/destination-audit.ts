/** Audit original supplier evidence without generating affiliate clicks. */
export function auditDestination(raw:string,kind:'official'|'approved_awin',advertiserId:string|null,publisherId:string,hosts:readonly string[]):string|null{
 try{
  let url=new URL(raw);
  if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
  if(kind==='approved_awin'){
   if(!['awin1.com','www.awin1.com'].includes(url.hostname)||url.pathname!=='/cread.php'||!advertiserId||!/^\d+$/.test(publisherId)||url.searchParams.getAll('awinmid').length!==1||url.searchParams.getAll('awinaffid').length!==1||url.searchParams.getAll('ued').length!==1||url.searchParams.get('awinmid')!==advertiserId||url.searchParams.get('awinaffid')!==publisherId)return null;
   url=new URL(url.searchParams.get('ued')!);
  }
  if(url.protocol!=='https:'||url.username||url.password||url.port||!hosts.includes(url.hostname)||['awin1.com','www.awin1.com'].includes(url.hostname))return null;
  return url.href;
 }catch{return null;}
}
export type DestinationStatus='reachable'|'broken'|'inconclusive'|'unresolved';
export function destinationStatus(status:number):DestinationStatus{
 if(status===404||status===410)return 'broken';
 if(status>=200&&status<300)return 'reachable';
 return 'inconclusive';
}
