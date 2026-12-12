import {canonicalPayload} from "./compact-payload.mjs";
import {createHash} from "node:crypto";

// Private offline orchestration. The trusted caller must verify the original
// archive and current source permissions. No production transport is enabled.
const token=v=>typeof v==="string"&&/^[A-Za-z0-9:_-]{1,200}$/.test(v);
const plain=v=>v!==null&&typeof v==="object"&&Object.getPrototypeOf(v)===Object.prototype;
export function* compactBatches(records){
 let batch=[],bytes=2;
 for(const row of records){
  if(!plain(row)||Object.keys(row).sort().join(",")!=="content,identity,observation,receipt"||
   !Object.values(row).every(plain)||!Object.keys(row.identity).length||
   Object.values(row.identity).some(v=>typeof v!=="string"||!v.trim()))throw Error("compact_invalid_envelope");
  for(const [k,v] of Object.entries(row)){
   if(Buffer.byteLength(canonicalPayload(v))>(k==="identity"?768:196608))throw Error("compact_field_limit");
  }
  const encoded=canonicalPayload(row),size=Buffer.byteLength(encoded)+1;
  // Conservative transport budget below the SQL JSONB size limit.
  if(size>2097150)throw Error("compact_batch_limit");
  if(batch.length&&(batch.length===250||bytes+size>2097152)){yield batch;batch=[];bytes=2;}
  batch.push(JSON.parse(encoded));bytes+=size;
 }
 if(batch.length)yield batch;
}

/** Replays a deterministic iterable twice without materialising all payloads.
 * First pass binds exact normalized bytes to the trusted manifest. The second
 * verifies committed receipts, caps new writes and checks the digest at seal.
 * @param {any} manifest
 * @param {()=>Iterable<any>} replay
 * @param {any} writer
 * @param {{maxBatches?:number,shouldContinue?:()=>boolean}} [options]
 */
export async function resumeCompactImport(manifest,replay,writer,{maxBatches=8,shouldContinue=()=>true}={}){
 if(!manifest||!token(manifest.scope)||!token(manifest.version)||
  typeof manifest.digest!=="string"||!/^[a-f0-9]{64}$/.test(manifest.digest)||
  typeof manifest.normalized_digest!=="string"||!/^[a-f0-9]{64}$/.test(manifest.normalized_digest)||
  !Number.isSafeInteger(manifest.expected_rows)||manifest.expected_rows<1||manifest.expected_rows>1000000||
  !Number.isFinite(Date.parse(manifest.observed_at))||typeof replay!=="function"||
  !writer||["begin","checkpoint","append","seal"].some(k=>typeof writer[k]!=="function")||
  !Number.isSafeInteger(maxBatches)||maxBatches<1||maxBatches>100)throw Error("compact_invalid_manifest");
 const m=Object.freeze({...manifest});
 const result=(state,c)=>({state,committedRows:c.committed_rows,nextSequence:c.next_sequence,privateOnly:true,noPublication:true,retentionAuthorized:false});
 const zero={committed_rows:0,next_sequence:0};
 const prefix=[0],hashes=[];
 const hash=createHash("sha256");
 for(const batch of compactBatches(replay())){
  if(!shouldContinue())return result("paused",zero);
  const text=canonicalPayload(batch);
  hash.update(text+"\n");
  hashes.push(createHash("sha256").update(text).digest("hex"));
  prefix.push(prefix.at(-1)+batch.length);
  if(prefix.at(-1)>m.expected_rows)throw Error("compact_count_mismatch");
 }
 if(prefix.at(-1)!==m.expected_rows||hash.digest("hex")!==m.normalized_digest)throw Error("compact_replay_mismatch");
 function check(c){
  if(!c||c.scope!==m.scope||c.version!==m.version||c.digest!==m.digest||
   c.normalized_digest!==m.normalized_digest||c.expected_rows!==m.expected_rows||Date.parse(c.observed_at)!==Date.parse(m.observed_at)||
   typeof c.sealed!=="boolean"||!Number.isSafeInteger(c.next_sequence)||c.next_sequence<0||
   c.next_sequence>=prefix.length||c.committed_rows!==prefix[c.next_sequence]||
   (c.sealed&&c.committed_rows!==m.expected_rows))throw Error("compact_checkpoint_mismatch");
  return c;
 }
 if(!shouldContinue())return result("paused",zero);
 await writer.begin(m);
 let c=check(await writer.checkpoint(m)),sequence=0,writes=0;
 for(const batch of compactBatches(replay())){
  if(!shouldContinue()||(sequence>=c.next_sequence&&writes>=maxBatches))return result("resumable",c);
  if(createHash("sha256").update(canonicalPayload(batch)).digest("hex")!==hashes[sequence])throw Error("compact_replay_changed");
  const committed=sequence<c.next_sequence;
  const r=await writer.append(m,sequence,batch);
  if(!r||r.sequence!==sequence||r.rows!==batch.length||typeof r.reused!=="boolean"||(committed&&!r.reused))throw Error("compact_receipt_mismatch");
  if(!committed){
   writes++;
   c=check(await writer.checkpoint(m));
   if(c.next_sequence<=sequence)throw Error("compact_checkpoint_not_advanced");
  }
  sequence++;
 }
 if(sequence!==hashes.length||c.committed_rows!==m.expected_rows)throw Error("compact_replay_changed");
 if(c.sealed)return result("sealed",c);
 if(!shouldContinue())return result("resumable",c);
 if(await writer.seal(m)!==m.expected_rows)throw Error("compact_seal_mismatch");
 c=check(await writer.checkpoint(m));
 if(!c.sealed)throw Error("compact_not_sealed");
 return result("sealed",c);
}
