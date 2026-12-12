/** One bounded conversion step. The sink MUST atomically persist its outcome
 * and cursor with compare-and-swap on the prior checkpoint. No public writes
 * are authorised by this orchestrator. A retry reads the same immutable page.
 */
export async function advancePneusCompactConversion({manifest,checkpoint,readPage,commitPage,limit=100}){
 if(typeof readPage!=="function"||typeof commitPage!=="function")throw Error("invalid_conversion_transport");
 const {digest,version,expected_rows:expected}=manifest??{};
 if(typeof digest!=="string"||!(/^[a-f0-9]{64}$/).test(digest)||version!=="gbp_v2"||manifest.sealed!==true||
 !Number.isInteger(expected)||expected<1||expected>25000||!Number.isInteger(limit)||limit<1||limit>250)throw Error("invalid_conversion_manifest");
 const {after,processed,revision,complete}=checkpoint??{};
 if(checkpoint?.digest!==digest||checkpoint?.version!==version||typeof after!=="string"||after.length>250||after.trim()!==after||
 !Number.isInteger(processed)||processed<0||processed>expected||!Number.isInteger(revision)||revision<0||
 typeof complete!=="boolean"||complete!==(processed===expected)||(processed===0)!==(after===""))throw Error("invalid_conversion_checkpoint");
 if(complete)return {status:"complete",checkpoint};
 const size=Math.min(limit,expected-processed);
 const page=await readPage({digest,version,after,limit:size});
 if(!Array.isArray(page?.rows)||page.rows.length!==size)throw Error("compact_conversion_count_mismatch");
 const seen=new Set();
 for(const r of page.rows){
  if(typeof r?.sku!=="string"||!r.sku||r.sku===after||seen.has(r.sku)||r.payload?.merchant_product_id!==r.sku||!["review","excluded"].includes(r.payload?.status))throw Error("compact_conversion_invalid_row");
  seen.add(r.sku);
 }
 const last=page.rows.at(-1).sku;
 if(page.nextAfter!==last)throw Error("compact_conversion_cursor_mismatch");
 const next={digest,version,after:last,processed:processed+size,revision:revision+1,complete:processed+size===expected};
 const result=await commitPage({previous:{...checkpoint},next:{...next},rows:page.rows});
 if(result?.status==="conflict")return {status:"conflict",checkpoint};
 if(result?.status!=="committed"||result.revision!==next.revision||result.processed!==next.processed||result.after!==next.after)throw Error("compact_conversion_commit_unconfirmed");
 return {status:next.complete?"complete":"advanced",checkpoint:next};
}
