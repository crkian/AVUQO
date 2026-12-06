import test from "node:test";
import assert from "node:assert/strict";
import {createAwinCompactMeasurement,compareAwinCompactSnapshots} from "../lib/feed-imports/compact-awin-measurement.mjs";

const row=(sku,extra={})=>({merchant_id:"496",merchant_product_id:sku,title:"Synthetic drill",price:"25.00",currency:"GBP",status:"review",reasons:[],metadata:{feed_id:"123",permission_status:"unverified",source_description_rights_confirmed:false,source_image_rights_confirmed:false,source_description:"Synthetic description ".repeat(100),source_catalogue_fields:{colour:"blue"},availability:"in_stock",source_updated_at:"2026-12-01"},...extra});
const snapshot=(rows,day,digest)=>({rows,expectedRows:rows.length,observedAt:"2026-12-0"+day+"T00:00:00Z",digest:digest.repeat(64)});
test("single snapshot measurement preserves parity and exposes aggregate counts only",()=>{
 const m=createAwinCompactMeasurement("496","123");
 m.add(row("one"));m.add(row("two",{status:"excluded"}));
 const r=m.finish(2);assert.equal(r.rows,2);assert.equal(r.excluded,1);
 assert.equal(r.exact_reconstruction,true);assert.equal(r.no_database_writes,true);
 assert.equal(r.retention_authorized,false);
 assert.throws(()=>m.add(row("one")),/compact_measurement_duplicate/);
 assert.throws(()=>m.finish(3),/compact_measurement_count/);
});
test("cross-snapshot differences retain content, observation and receipt distinctions",()=>{
 const a=["same","content","observation","both","receipt","absent"].map(x=>row(x));
 const b=[row("same"),row("content",{title:"Changed"}),row("observation",{price:"24.00"}),row("both",{title:"Changed",price:"23.00"}),row("receipt"),row("added")];
 b[4].metadata.source_updated_at="2026-12-02";
 const r=compareAwinCompactSnapshots("496","123",snapshot(a,1,"a"),snapshot(b,2,"b"));
 assert.deepEqual(r.delta,{added:1,absent:1,unchanged:1,content_changed:1,observation_changed:1,both_changed:1,receipt_only:1});
 assert.ok(r.modeled_total_bytes<r.original_payload_bytes);
 assert.equal(r.absence_withdrawal_authorized,false);
 assert.equal(r.retention_authorized,false);
});
test("comparison rejects duplicate, incomplete, foreign and unordered snapshots",()=>{
 const a=snapshot([row("one")],1,"a"),b=snapshot([row("one")],2,"b");
 assert.throws(()=>compareAwinCompactSnapshots("496","123",b,a),/compact_comparison_manifest/);
 assert.throws(()=>compareAwinCompactSnapshots("496","123",a,{...b,expectedRows:2}),/compact_comparison_count/);
 assert.throws(()=>compareAwinCompactSnapshots("496","123",a,snapshot([row("one"),row("one")],2,"b")),/compact_comparison_membership/);
 assert.throws(()=>compareAwinCompactSnapshots("496","123",a,snapshot([row("one",{merchant_id:"497"})],2,"b")),/compact_awin_scope/);
});
