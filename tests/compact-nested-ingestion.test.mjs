import test from "node:test";
import assert from "node:assert/strict";
import {createNestedAwinReplay} from "../lib/feed-imports/compact-nested-ingestion.mjs";
const scope={sourceId:"source-a",merchant:"736",feed:"48599"};
const row=i=>({id:"id-"+i,run_id:"run-"+i,source_id:"source-a",source_record_id:"sku",raw_data:{feed_id:"48599",permitted_image_gallery:["https://example.invalid/"+ "a".repeat(500)],catalogue_classification:{category:"food"},unknown:1},normalized_data:{merchantExternalId:"736",description:"Synthetic text ".repeat(500),raw:{evidence:"synthetic"},price:i},status:"processed"});
test("nested pooling reconstructs repeated content, preserves null and missing fields",()=>{
 const p=createNestedAwinReplay(scope);const a=row(1);a.normalized_data.description=null;delete a.raw_data.catalogue_classification;
 assert.deepEqual(p.restore(p.split(a)),a);
 const q=createNestedAwinReplay(scope);const r=q.measure(Array.from({length:30},(_,i)=>row(i)),30);
 assert.ok(r.modeled_total_bytes<r.original_payload_bytes);assert.equal(r.retention_authorized,false);
});
test("rejects scope mismatch, collisions in envelope and unknown references",()=>{
 const p=createNestedAwinReplay(scope);const a=p.split(row(1));
 assert.throws(()=>p.split({...row(2),source_id:"foreign"}),/nested_scope_mismatch/);
 assert.throws(()=>p.restore({...a,refs:{...a.refs,"raw_data:unknown":"a".repeat(64)}}),/nested_invalid_reference/);
 assert.throws(()=>p.restore({...a,remainder:{...a.remainder,normalized_data:{...a.remainder.normalized_data,description:"overwrite"}}}),/nested_invalid_reference/);
 const q=createNestedAwinReplay(scope);assert.throws(()=>q.measure([row(1),row(1)],2),/nested_duplicate_or_count/);
});
