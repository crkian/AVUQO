import test from "node:test";
import assert from "node:assert/strict";
import {rehearseHistoricalFeedRows} from "../lib/feed-imports/compact-historical-replay.mjs";
const row=(i)=>({id:"record-"+i,import_id:"run-"+i,merchant_id:"45747",merchant_product_id:"sku-one",created_at:"2026-12-01T00:00:00Z",title:"Synthetic craft kit",price:25,currency:"GBP",status:"review",reasons:[],metadata:{feed_id:"F1356",description:"Synthetic description ".repeat(100)},review_decision:null,review_notes:null,reviewed_by:null,reviewed_at:null,unknown:{preserved:true}});
const run=rows=>rehearseHistoricalFeedRows({merchant:"45747",feed:"F1356",rows,expectedRows:rows.length});
test("historical replay preserves all original fields and repeated observations",()=>{
 const r=run(Array.from({length:30},(_,i)=>row(i)));
 assert.equal(r.rows,30);assert.equal(r.exact_reconstruction,true);
 assert.ok(r.modeled_total_bytes<r.original_payload_bytes);
 assert.equal(r.retention_authorized,false);assert.equal(r.no_database_writes,true);
});
test("foreign supplier, feed and duplicate membership fail closed",()=>{
 assert.throws(()=>run([{...row(1),merchant_id:"736"}]),/historical_scope_or_count/);
 assert.throws(()=>run([{...row(1),metadata:{feed_id:"other"}}]),/historical_scope_or_count/);
 assert.throws(()=>run([row(1),row(1)]),/historical_duplicate_identity/);
 assert.throws(()=>run([row(1),{...row(1),id:"other"}]),/historical_duplicate_identity/);
 assert.throws(()=>rehearseHistoricalFeedRows({merchant:"45747",feed:"F1356",rows:[row(1)],expectedRows:2}),/historical_count_mismatch/);
});
