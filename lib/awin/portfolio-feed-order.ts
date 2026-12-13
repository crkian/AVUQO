type Feed={advertiser:string;feed:string};
type Attempt={advertiser_id:string|null;feed_id:string|null;started_at:string};
export function selectPortfolioFeed<T extends Feed>(feeds:readonly T[],attempts:readonly Attempt[],offset=0):T|undefined{
 const last=new Map<string,number>();
 for(const a of attempts){
  if(!a.advertiser_id||!a.feed_id)continue;
  const time=Date.parse(a.started_at);
  if(!Number.isFinite(time))continue;
  const key=a.advertiser_id+":"+a.feed_id;
  last.set(key,Math.max(last.get(key)??0,time));
 }
 const ordered=[...feeds].sort((a,b)=>(last.get(a.advertiser+":"+a.feed)??0)-(last.get(b.advertiser+":"+b.feed)??0));
 return ordered.length?ordered[offset%ordered.length]:undefined;
}

/** An exact Rit failure earns a read-only retry before staging again. */
export function needsRitCapacityPreflight(feed:Feed,attempts:readonly (Attempt&{outcome_code?:string|null})[]):boolean{
 if(feed.advertiser!=="131305"||feed.feed!=="F5200")return false;
 const last=attempts.filter(a=>a.advertiser_id===feed.advertiser&&a.feed_id===feed.feed&&Number.isFinite(Date.parse(a.started_at))).sort((a,b)=>Date.parse(b.started_at)-Date.parse(a.started_at))[0];
 if(!last)return true;
 const code=last.outcome_code??"";
 return ["retail_capacity_preflight_expanded_size_limit","retail_capacity_preflight_invalid_compression","retail_capacity_preflight_invalid_utf8","portfolio_compressed_feed_expanded_size_limit","portfolio_compressed_feed_invalid_compression","portfolio_compressed_feed_invalid_utf8"].includes(code)||code==="retail_capacity_preflight_failed"||code==="portfolio_import_failed"||code==="portfolio_import_validation_or_provider_failure"||code==="portfolio_compressed_feed_invalid_or_oversized"||code.startsWith("portfolio_feed_preflight_")||code==="portfolio_feed_preflight_failed"||code==="portfolio_no_live_verified_rows";
}
