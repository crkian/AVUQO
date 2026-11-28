/** Fixed, bounded consecutive groups. One group every 15 minutes, covering
 * every position of a stable inventory without overlapping the previous group.
 * The next authenticated row count corrects changes in inventory length. */
export const TYRE_BATCH_SIZE=1200;
export const TYRE_BATCHES_PER_RUN=4;
export function tyreRecheckWindow(expected,now){
 const rows=Number.isSafeInteger(expected)&&expected>=1000&&expected<=100000?expected:31227;
 if(!Number.isFinite(now)||now<0)throw Error("invalid tyre recheck clock");
 const span=TYRE_BATCH_SIZE*TYRE_BATCHES_PER_RUN;
 const groupCount=Math.ceil(rows/span);
 const group=Math.floor(now/(15*60000))%groupCount;
 return {group,groupCount,start:group*span,end:(group+1)*span};
}
