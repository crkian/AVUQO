/** Exact feed-specific row ceilings; byte and permission gates remain separate. */
export function retailFeedRowLimit(advertiser,feed){
 if(advertiser==='131305'&&feed==='F5200')return 7500;
 if(advertiser==='130141'&&feed==='F4553')return 20000;
 return 5000;
}
