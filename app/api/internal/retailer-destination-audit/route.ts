import {NextRequest,NextResponse} from 'next/server';
import {createAdminClient} from '../../../../lib/supabase/admin';
import {PARTNERS} from '../../../../lib/partners/advertiser-directory';
import {auditDestination,destinationStatus,type DestinationStatus} from '../../../../lib/partners/destination-audit';
export const maxDuration=60;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(request:NextRequest){
 const secret=process.env.CRON_SECRET;
 if(!secret||secret.length<16||request.headers.get('authorization')!==`Bearer ${secret}`)return reply({error:'Unauthorized'},401);
 // Dormant until the consolidated release explicitly enables its schedule.
 if(process.env.AVUQO_DESTINATION_AUDIT_ENABLED!=='true')return reply({status:'disabled'});
 try{
  const db=createAdminClient();
  const {data,error}=await db.from('system_controls').select('control_key,enabled').in('control_key',['source_ingestion','global_emergency_stop']);
  const switches=new Map(data?.map(r=>[r.control_key,r.enabled])??[]);
  if(error||switches.get('source_ingestion')!==true||switches.get('global_emergency_stop')!==false)return reply({status:'disabled_or_unavailable'},503);
  const publisher=process.env.AWIN_PUBLISHER_ID??'';
  // Inputs come solely from the reviewed static partner directory, never the request.
  const tasks=PARTNERS.flatMap(partner=>{
   const hosts=partner.links.filter(l=>l.kind==='official').flatMap(l=>{try{return [new URL(l.href).hostname]}catch{return []}});
   return partner.links.map(link=>({partner:partner.slug,label:link.label,destination:auditDestination(link.href,link.kind,partner.advertiserId,publisher,hosts)}));
  }).slice(0,36);
  const results:{partner:string;label:string;status:DestinationStatus;httpStatus:number|null}[]=[];
  for(let i=0;i<tasks.length;i+=4){
   results.push(...await Promise.all(tasks.slice(i,i+4).map(async task=>{
    let status:DestinationStatus='unresolved',httpStatus:number|null=null;
    if(task.destination){
     try{
      // Do not follow redirects or request affiliate tracking endpoints.
      const response=await fetch(task.destination,{method:'HEAD',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(4000)});
      httpStatus=response.status;status=destinationStatus(response.status);
     }catch{status='inconclusive';}
    }
    return {partner:task.partner,label:task.label,status,httpStatus};
   })));
  }
  const counts={reachable:0,broken:0,inconclusive:0,unresolved:0};for(const result of results)counts[result.status]++;
  const date=new Date().toISOString().slice(0,10);
  const saved=await db.from('trust_metric_snapshots').insert({metric_key:'retailer_destination_broken_count',metric_value:counts.broken,period_start:date,period_end:date,metadata:{scope:'registered_partner_links_only',counts,results,affiliate_clicks_generated:false,price_verified:false}});
  if(saved.error)return reply({status:'recording_failed'},503);
  return reply({status:'checked',counts,checked:results.length});
 }catch{return reply({status:'unavailable'},503);}
}
