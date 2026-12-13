/** Exact feed-specific row ceilings; byte and permission gates remain separate. */
export function retailFeedRowLimit(advertiser,feed){
 if(advertiser==='131305'&&feed==='F5200')return 7500;
 if(advertiser==='130141'&&feed==='F4553')return 20000;
 return 5000;
}

/** Rit has passed the compressed download boundary but failed decode/expansion.
 * Raise only its expanded byte ceiling; retain its 7500-row and 3 MB download limits.
 * @param {string} advertiser
 * @param {string} feed
 */
export function ritExpandedFeedLimit(advertiser,feed){
 return advertiser==="131305"&&feed==="F5200"?32_000_000:null;
}
