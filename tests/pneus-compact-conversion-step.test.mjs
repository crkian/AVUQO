import test from "node:test";
import assert from "node:assert/strict";
import {advancePneusCompactConversion as advance} from "../lib/awin/pneus-compact-conversion-step.mjs";
const digest="a".repeat(64),version="gbp_v2";
const manifest={digest,version,expected_rows:3,sealed:true};
const initial={digest,version,after:"",processed:0,revision:0,complete:false};
const rows=["a","b","c"].map(sku=>({sku,payload:{merchant_product_id:sku,status:"review"}}));
const readPage=async({after,limit})=>{const start=after?rows.findIndex(r=>r.sku===after)+1:0;const page=rows.slice(start,start+limit);return {rows:page,nextAfter:page.at(-1)?.sku??null};};
const commitPage=async({next})=>({status:"committed",revision:next.revision,processed:next.processed,after:next.after});
const run=(extra={})=>advance({manifest,checkpoint:initial,readPage,commitPage,limit:2,...extra});
test("bounded progress and terminal partial batch",async()=>{
 const first=await run();assert.equal(first.status,"advanced");assert.equal(first.checkpoint.after,"b");assert.equal(first.checkpoint.processed,2);
 const last=await run({checkpoint:first.checkpoint});assert.equal(last.status,"complete");assert.equal(last.checkpoint.processed,3);assert.equal(last.checkpoint.revision,2);
 assert.deepEqual(await run({checkpoint:last.checkpoint,readPage:async()=>{throw Error("unexpected read");}}),last);
});
test("failed commit leaves input checkpoint unchanged and retry reads same page",async()=>{
 const calls=[];
 const read=async args=>{calls.push(args);return readPage(args);};
 await assert.rejects(run({readPage:read,commitPage:async()=>{throw Error("lost connection");}}),/lost connection/);
 assert.deepEqual(initial,{digest,version,after:"",processed:0,revision:0,complete:false});
 await run({readPage:read});assert.deepEqual(calls[0],calls[1]);
});
test("conflicts do not advance and malformed acknowledgements fail",async()=>{
 assert.deepEqual(await run({commitPage:async()=>({status:"conflict"})}),{status:"conflict",checkpoint:initial});
 await assert.rejects(run({commitPage:async()=>({status:"committed",revision:1,processed:2,after:"wrong"})}),/commit_unconfirmed/);
});
test("invalid manifest, checkpoint and page never reach commit",async()=>{
 let commits=0;const sink=async()=>{commits++;};
 for(const [extra,pattern] of [
 [{manifest:{...manifest,sealed:false}},/invalid_conversion_manifest/],
 [{checkpoint:{...initial,digest:"b".repeat(64)}},/invalid_conversion_checkpoint/],
 [{checkpoint:{...initial,processed:1}},/invalid_conversion_checkpoint/],
 [{readPage:async()=>({rows:[rows[0]],nextAfter:"a"})},/count_mismatch/],
 [{readPage:async()=>({rows:[rows[0],rows[0]],nextAfter:"a"})},/invalid_row/],
 [{readPage:async()=>({rows:rows.slice(0,2),nextAfter:"wrong"})},/cursor_mismatch/]
 ])await assert.rejects(run({...extra,commitPage:sink}),pattern);
 assert.equal(commits,0);
});
