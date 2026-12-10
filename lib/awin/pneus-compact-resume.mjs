import {replayPneusSnapshot,buildPneusCompactFirstSnapshot,pneusCompactFirstSqlBatches} from "./pneus-compact-shadow.mjs";

/** Private orchestration candidate. The caller supplies a trusted archive and
 * a DBA-only transport; this module cannot publish, delete or access secrets.
 * Every retry replays the original digest and validates committed receipts.
 */
/** @param {any} input
 * @param {any} writer
 * @param {{maxBatches?: number, shouldContinue?: () => boolean | Promise<boolean>}} [options]
 */
export async function resumePneusCompactSnapshot(input,writer,{maxBatches=8,shouldContinue=()=>true}={}){
 if(typeof shouldContinue!=="function"||!Number.isSafeInteger(maxBatches)||maxBatches<1||maxBatches>100||
  !writer||["begin","checkpoint","append","seal"].some(k=>typeof writer[k]!=="function"))
  throw Error("invalid_compact_writer");
 const snapshot=await replayPneusSnapshot(input);
 const {artifact}=buildPneusCompactFirstSnapshot(snapshot);
 const manifest={digest:artifact.sha256,version:artifact.normalizationVersion,
  expected_rows:artifact.expectedRows,expected_excluded:artifact.excluded,observed_at:artifact.observedAt};
 const batches=Array.from(pneusCompactFirstSqlBatches(artifact));
 const prefix=[0];
 for(const b of batches)prefix.push(prefix.at(-1)+b.length);
 if(prefix.at(-1)!==manifest.expected_rows)throw Error("compact_writer_count_mismatch");
 function validate(c){
  if(!c||c.digest!==manifest.digest||c.version!==manifest.version||
   c.expected_rows!==manifest.expected_rows||c.expected_excluded!==manifest.expected_excluded||
   Date.parse(c.observed_at)!==Date.parse(manifest.observed_at)||typeof c.sealed!=="boolean"||
   !Number.isSafeInteger(c.next_sequence)||c.next_sequence<0||c.next_sequence>batches.length||
   c.committed_rows!==prefix[c.next_sequence]||(c.sealed&&c.next_sequence!==batches.length))
   throw Error("compact_writer_checkpoint_mismatch");
  return c;
 }
 const result=(state,c)=>({state,committedRows:c.committed_rows,nextSequence:c.next_sequence,
  total:manifest.expected_rows,privateOnly:true,noPublication:true,retentionAuthorized:false});
 if(!(await shouldContinue()))return result("paused",{committed_rows:0,next_sequence:0});
 await writer.begin(manifest);
 let c=validate(await writer.checkpoint(manifest));
 let processed=0;
 // Verify each receipt, including already committed chunks, before sealing.
 // The bounded write budget applies to new appends; previous receipts are
 // checked against exact replay, not blindly skipped.
 for(let sequence=0;sequence<batches.length;sequence++){
  if(!(await shouldContinue())||(sequence>=c.next_sequence&&processed>=maxBatches))
   return result("resumable",c);
  const wasCommitted=sequence<c.next_sequence;
  const receipt=await writer.append(manifest,sequence,batches[sequence]);
  if(!receipt||receipt.sequence!==sequence||receipt.rows!==batches[sequence].length||
   typeof receipt.reused!=="boolean"||(wasCommitted&&!receipt.reused))
   throw Error("compact_writer_receipt_mismatch");
  if(!wasCommitted){
   processed++;
   c=validate(await writer.checkpoint(manifest));
   if(c.next_sequence<=sequence)throw Error("compact_writer_checkpoint_not_advanced");
  }
 }
 if(c.sealed)return result("sealed",c);
 if(!(await shouldContinue()))return result("resumable",c);
 const count=await writer.seal(manifest);
 if(count!==manifest.expected_rows)throw Error("compact_writer_seal_mismatch");
 c=validate(await writer.checkpoint(manifest));
 if(!c.sealed)throw Error("compact_writer_not_sealed");
 return result("sealed",c);
}
