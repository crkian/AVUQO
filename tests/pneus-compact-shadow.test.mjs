import test from "node:test";
import assert from "node:assert/strict";
import {gzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import {replayPneusSnapshot,restorePneusRow,comparePneusSnapshots,buildPneusShadowLedger,restorePneusLedgerSnapshot,pneusCanonicalWriterBatches,buildPneusNormalizationPair,restorePneusNormalizationPair,buildPneusCompactFirstSnapshot,restorePneusCompactFirstSnapshot,pneusCompactFirstSqlBatches} from "../lib/awin/pneus-compact-shadow.mjs";
import {preparePneusPrivateBatch} from "../lib/awin/pneus-online-private.ts";
const header=["merchant_id","merchant_product_id","product_name","search_price","in_stock",
 "last_updated","description","delivery_cost","aw_deep_link"];
const row=(sku,price="89.99",title="Synthetic tyre",updated="2026-11-24",stock="1",delivery="5.00")=>
 ["15236",sku,title,price,stock,updated,"Synthetic description",delivery,
  "https://www.awin1.com/pclick.php?m=15236&a=3135746&p=123"];
const csv=rows=>[header,...rows].map(cells=>cells.map(x=>'"'+x.replaceAll('"','""')+'"').join(",")).join("\n")+"\n";
function input(rows,observedAt="2026-11-25T08:46:00Z"){
 const bytes=Buffer.from(csv(rows));
 return {compressed:gzipSync(bytes),sha256:createHash("sha256").update(bytes).digest("hex"),
  expectedRows:rows.length,observedAt};
}
test("decompressed digest, row count, normalized replay and missing currency quarantine",async()=>{
 const rows=[row("001"),row("002","90.10",'Tyre, "test"\nvariant')];
 const snapshot=await replayPneusSnapshot(input(rows));
 assert.equal(snapshot.members.size,2);
 assert.equal(snapshot.excluded,2);
 assert.equal(snapshot.privateOnly,true);
 assert.equal(snapshot.noPublication,true);
 const expected=preparePneusPrivateBatch("15236","26513",header,rows);
 for(const r of expected){
  const restored=restorePneusRow(snapshot,r.merchant_product_id);
  assert.deepEqual(restored,r);
  assert.equal(restored.currency,"");
  assert.equal(restored.metadata.release_approved,false);
  assert.equal(restored.metadata.tyre_fitment_verified,false);
 }
});
test("classifies membership and separate content, terms, stock and timestamp changes",async()=>{
 const a=await replayPneusSnapshot(input([row("same"),row("gone"),row("price"),row("title"),row("both"),row("timestamp"),row("delivery"),row("stock")]));
 const b=await replayPneusSnapshot(input([row("same"),row("new"),row("price","90.00"),row("title","89.99","Other title"),
  row("both","90.00","Other title"),row("timestamp","89.99","Synthetic tyre","2026-11-25"),
  row("delivery","89.99","Synthetic tyre","2026-11-24","1","7.00"),
  row("stock","89.99","Synthetic tyre","2026-11-24","0")],"2026-11-25T12:46:00Z"));
 assert.deepEqual(comparePneusSnapshots(a,b),{added:1,absent:1,unchanged:1,contentChanged:1,
  observationChanged:3,bothChanged:1,sourceTimestampOnly:1,privateOnly:true,noPublication:true});
 assert.equal(a.members.size,8);
 assert.throws(()=>comparePneusSnapshots(b,a),/shadow_snapshot_order/);
});
test("replay is deterministic and repeated payloads can share hash entries",async()=>{
 const i=input([row("a"),row("b")]);
 const a=await replayPneusSnapshot(i),b=await replayPneusSnapshot(i);
 assert.deepEqual(a,b);
 assert.equal(a.contents.size,1);
 assert.equal(a.observations.size,1);
});
test("refuses incorrect digest, incomplete and excessive counts, malformed gzip and zero rows",async()=>{
 const i=input([row("a")]);
 await assert.rejects(replayPneusSnapshot({...i,sha256:"0".repeat(64)}),/shadow_digest_mismatch/);
 await assert.rejects(replayPneusSnapshot({...i,expectedRows:2}),/shadow_count_mismatch/);
 await assert.rejects(replayPneusSnapshot({...i,expectedRows:0}),/invalid_shadow_input/);
 await assert.rejects(replayPneusSnapshot({...i,expectedRows:100001}),/invalid_shadow_input/);
 await assert.rejects(replayPneusSnapshot({...i,compressed:Buffer.from("bad")}),/invalid_shadow_input/);
});
test("duplicate across 250-row boundary and cross-advertiser rows fail closed",async()=>{
 const rows=Array.from({length:250},(_,i)=>row("sku-"+i));
 await assert.rejects(replayPneusSnapshot(input([...rows,rows[0]])),/invalid_or_duplicate_product_id/);
 const bad=row("x");bad[0]="9999";
 await assert.rejects(replayPneusSnapshot(input([bad])),/cross_advertiser_product/);
});
test("changed normalized payload hash is rejected on restore",async()=>{
 const s=await replayPneusSnapshot(input([row("a")]));
 const member=s.members.get("a");
 s.observations.get(member.observationHash).price="1.00";
 assert.throws(()=>restorePneusRow(s,"a"),/shadow_payload_mismatch/);
});
test("incomplete manifest cannot mark other SKUs absent",async()=>{
 const a=await replayPneusSnapshot(input([row("a"),row("b")]));
 const b=await replayPneusSnapshot(input([row("a")],"2026-11-25T12:46:00Z"));
 b.expectedRows=2;
 assert.throws(()=>comparePneusSnapshots(a,b),/invalid_shadow_manifest/);
});

test("two-snapshot ledger round trips both memberships and pools unchanged content",async()=>{
 const a=await replayPneusSnapshot(input([row("same"),row("price"),row("gone")]));
 const b=await replayPneusSnapshot(input([row("same"),row("price","92.00"),row("new")],"2026-11-25T12:46:00Z"));
 const ledger=JSON.parse(JSON.stringify(buildPneusShadowLedger(a,b)));
 assert.equal(ledger.retentionAuthorized,false);
 assert.equal(ledger.delta.added,1);
 assert.equal(ledger.delta.absent,1);
 assert.ok(ledger.metrics.pooledContentPayloads<ledger.metrics.originalContentReferences);
 for(const original of [a,b]){
  const restored=restorePneusLedgerSnapshot(ledger,original.sha256);
  assert.equal(restored.members.size,original.members.size);
  for(const sku of original.members.keys())
   assert.deepEqual(restorePneusRow(restored,sku),restorePneusRow(original,sku));
 }
 const corrupted=structuredClone(ledger);
 corrupted.snapshots[0].members.push(corrupted.snapshots[0].members[0]);
 assert.throws(()=>restorePneusLedgerSnapshot(corrupted,a.sha256),/duplicate_shadow_ledger_key/);
 const tampered=structuredClone(ledger);
 tampered.contents[0][1].title="changed";
 assert.throws(()=>restorePneusLedgerSnapshot(tampered,a.sha256),/shadow_payload_mismatch/);
});

test("canonical writer transport preserves fingerprints and all memberships across bounded batches",async()=>{
 const s=await replayPneusSnapshot(input(Array.from({length:251},(_,i)=>row("sku-"+i))));
 const batches=Array.from(pneusCanonicalWriterBatches(s));
 assert.deepEqual(batches.map(b=>b.length),[250,1]);
 for(const entry of batches.flat()){
  const m=s.members.get(entry.sku);
  assert.equal(createHash("sha256").update("pneus-shadow-v1\ncontent\n"+entry.content_text).digest("hex"),m.contentHash);
  assert.equal(createHash("sha256").update("pneus-shadow-v1\nobservation\n"+entry.observation_text).digest("hex"),m.observationHash);
  assert.deepEqual(JSON.parse(entry.content_text),s.contents.get(m.contentHash));
  assert.equal(entry.source_updated_at,m.sourceUpdatedAt);
 }
 s.contents.get(s.members.get("sku-0").contentHash).title="corrupted";
 assert.throws(()=>Array.from(pneusCanonicalWriterBatches(s)),/shadow_payload_mismatch/);
});

test("GBP v2 replay preserves original snapshot digest and legacy normalization",async()=>{
 const rows=[row("gbp-1"),row("gbp-2","91.25")];
 const source=input(rows);
 const legacy=await replayPneusSnapshot(source);
 const current=await replayPneusSnapshot({...source,normalizationVersion:"gbp_v2"});
 assert.equal(current.sha256,legacy.sha256);
 assert.equal(current.excluded,0);
 assert.equal(legacy.excluded,2);
 for(const sku of current.members.keys()){
  const result=restorePneusRow(current,sku);
  assert.equal(result.currency,"GBP");
  assert.equal(result.status,"review");
  assert.equal(result.metadata.currency_source,"pneus_uk_programme_gbp_private_only");
  assert.equal(result.metadata.source_currency_explicit,false);
  assert.equal(result.metadata.release_approved,false);
  assert.equal(result.metadata.source_image_rights_confirmed,false);
  assert.equal(restorePneusRow(legacy,sku).currency,"");
 }
 assert.deepEqual(await replayPneusSnapshot({...source,normalizationVersion:"gbp_v2"}),current);
 await assert.rejects(replayPneusSnapshot({...source,normalizationVersion:"unknown"}),/invalid_shadow_normalization_version/);
});

test("same physical archive independently restores legacy and GBP normalization without price deltas",async()=>{
 const i=input([row("same"),row("other","92.00")]);
 const legacy=await replayPneusSnapshot(i),current=await replayPneusSnapshot({...i,normalizationVersion:"gbp_v2"});
 const pair=JSON.parse(JSON.stringify(buildPneusNormalizationPair(legacy,current)));
 assert.equal(pair.retentionAuthorized,false);
 assert.equal(pair.snapshots[0].sha256,pair.snapshots[1].sha256);
 for(const original of [legacy,current]){
  const restored=restorePneusNormalizationPair(pair,original.normalizationVersion);
  for(const sku of original.members.keys())assert.deepEqual(restorePneusRow(restored,sku),restorePneusRow(original,sku));
 }
 assert.throws(()=>comparePneusSnapshots(legacy,current),/shadow_cross_version_comparison/);
 assert.throws(()=>buildPneusNormalizationPair(current,legacy),/shadow_normalization_pair_invalid/);
 const tampered=structuredClone(pair);tampered.snapshots[1].members[0][0]="wrong-sku";
 assert.throws(()=>restorePneusNormalizationPair(tampered,"gbp_v2"),/shadow_normalization_membership_mismatch/);
 const corrupted=structuredClone(pair);corrupted.snapshots[1].excluded++;
 assert.throws(()=>restorePneusNormalizationPair(corrupted,"legacy"),/shadow_exclusion_count_mismatch/);
});

test("compact-first artifact restores every SKU without legacy SQL rows",async()=>{
 const rows=Array.from({length:251},(_,i)=>row("sku-"+i));
 rows[250]=row("sku-250","92.00");
 for(const normalizationVersion of ["legacy","gbp_v2"]){
  const original=await replayPneusSnapshot({...input(rows),normalizationVersion});
  const {artifact,metrics}=buildPneusCompactFirstSnapshot(original);
  assert.equal(artifact.retentionAuthorized,false);
  assert.equal(metrics.memberCount,251);
  assert.equal(metrics.contentCount,1);
  assert.equal(metrics.observationCount,2);
  assert.ok(metrics.serializedCompactBytes<metrics.logicalFullRowBytes);
  const restored=restorePneusCompactFirstSnapshot(JSON.parse(JSON.stringify(artifact)));
  for(const sku of original.members.keys())assert.deepEqual(restorePneusRow(restored,sku),restorePneusRow(original,sku));
  const corrupt=structuredClone(artifact);corrupt.contents[0][1].title="tampered";
  assert.throws(()=>restorePneusCompactFirstSnapshot(corrupt),/shadow_payload_mismatch/);
  const missing=structuredClone(artifact);missing.members.pop();
  assert.throws(()=>restorePneusCompactFirstSnapshot(missing),/invalid_shadow_manifest/);
  const duplicate=structuredClone(artifact);duplicate.members.push(duplicate.members[0]);
  assert.throws(()=>restorePneusCompactFirstSnapshot(duplicate),/duplicate_shadow_ledger_key/);
  assert.throws(()=>restorePneusCompactFirstSnapshot({...artifact,retentionAuthorized:true}),/invalid_compact_first_artifact/);
 }
});

test("compact SQL transport restores exact rows in bounded batches and fails before emitting corrupt artifacts",async()=>{
 const original=await replayPneusSnapshot({...input(Array.from({length:251},(_,i)=>row("sql-sku-"+i))),normalizationVersion:"gbp_v2"});
 const {artifact}=buildPneusCompactFirstSnapshot(original);
 const batches=Array.from(pneusCompactFirstSqlBatches(artifact));
 assert.deepEqual(batches.map(b=>b.length),[250,1]);
 for(const b of batches)assert.ok(Buffer.byteLength(JSON.stringify(b))<=4*1024*1024);
 assert.deepEqual(batches.flat(),Array.from(original.members.keys(),sku=>restorePneusRow(original,sku)));
 const tampered=structuredClone(artifact);tampered.members.pop();
 assert.throws(()=>pneusCompactFirstSqlBatches(tampered).next(),/invalid_shadow_manifest/);
});
