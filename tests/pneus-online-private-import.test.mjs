import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pneusPrivateSourceGate,locatePneusFeed,validatePneusIdentity,pneusPrivateObjectKey,
 pneusPrivateHeader,preparePneusPrivateBatch,preparePneusUkGbpBatch,pneusNormalizationVersion,pneusSnapshotDisposition}
 from "../lib/awin/pneus-online-private.ts";

const programme={advertiser_id:"15236",joined_programme_observed:true,
 feed_permission_confirmed:false,approval_evidence_ref:"",valid_until:""};
const source={status:"paused",sync_enabled:false,metadata:{awin_advertisers:[programme]}};
const authorized={...source,metadata:{awin_advertisers:[
 {...programme,feed_permission_confirmed:true,approval_evidence_ref:"OWNER_APPROVAL_REFERENCE_2026"}]}};
test("unconfirmed joined feed cannot be downloaded or staged",()=>{
 assert.equal(pneusPrivateSourceGate(source),"feed_permission_unconfirmed");
 assert.equal(pneusPrivateSourceGate({...authorized,status:"active"}),"source_not_paused");
 assert.equal(pneusPrivateSourceGate({...authorized,sync_enabled:true}),"source_not_paused");
 assert.equal(pneusPrivateSourceGate({...authorized,metadata:{awin_advertisers:[]}}),"programme_not_joined");
 assert.equal(pneusPrivateSourceGate({...authorized,metadata:{awin_advertisers:[
  {...programme,feed_permission_confirmed:true,approval_evidence_ref:""}]}}),"approval_evidence_missing");
 assert.equal(pneusPrivateSourceGate({...authorized,metadata:{awin_advertisers:[
  {...programme,feed_permission_confirmed:true,approval_evidence_ref:"REF-VALID-003",valid_until:"2020-01-01"}]}}),"approval_expired");
 assert.equal(pneusPrivateSourceGate(authorized),"ready");
});
test("Awin feed inventory must match exactly one active seller and feed ID",()=>{
 const header=["Advertiser ID","Membership Status","Feed ID","Datafeed Format","URL"];
 const row=["15236","active","26513","Awin","https://example.invalid/not-a-real-feed"];
 assert.equal(locatePneusFeed(header,[row]),row[4]);
 assert.throws(()=>locatePneusFeed(header,[[...row.slice(0,2),"26514",...row.slice(3)]]));
 assert.throws(()=>locatePneusFeed(header,[row,row]));
 assert.throws(()=>locatePneusFeed(header,[[...row.slice(0,3),"Google",row[4]]]));
 assert.throws(()=>locatePneusFeed(header,[[...row.slice(0,1),"pending",...row.slice(2)]]));
});
test("cross-advertiser and duplicate merchant product IDs fail closed",()=>{
 const header=["merchant_id","merchant_product_id","product_name","search_price","currency"];
 const seen=new Set();
 validatePneusIdentity(header,["15236","retailer-sku-1","Tyre A","99.00","GBP"],seen);
 assert.throws(()=>validatePneusIdentity(header,["15236","retailer-sku-1","Tyre A","99.00","GBP"],seen));
 assert.throws(()=>validatePneusIdentity(header,["12715","retailer-sku-2","Tyre B","99.00","GBP"],seen));
 assert.throws(()=>validatePneusIdentity(header,["15236","sku-3","Tyre C"],seen));
});
test("content-addressed private snapshot path has no user-supplied host or source URL",()=>{
 const digest="a".repeat(64);
 assert.equal(pneusPrivateObjectKey(digest),"pneus-online/15236/26513/"+digest+".csv.gz");
 assert.throws(()=>pneusPrivateObjectKey("https://example.com/foo"));
});

test("large authenticated Pneus feed has resumable execution time and stage-only failure diagnostics",()=>{
 const code=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
 assert.match(code,/export const maxDuration=300/);
 for(const stage of ["source_gate","job_lookup","resume_snapshot","credentials","capture_snapshot"])
  assert.ok(code.includes('stage="'+stage+'"'),stage);
 assert.match(code,/diagnostic_stage:stage,no_publication:true,private_only:true/);
 assert.match(code,/pneusPrivateSourceGate/);
 assert.match(code,/validatePneusIdentity/);
 assert.doesNotMatch(code,/console\.(log|warn|error)\(.*(downloadUrl|key|publisher|bytes)/);
});

const leanHeader=["merchant_id","merchant_product_id","product_name","search_price",
 "aw_deep_link","in_stock"];
const privateRow=["15236","pneus-tyre-1","Synthetic private tyre","89.99",
 "https://www.awin1.com/pclick.php?m=15236&a=3135746&p=123","1"];
test("Pneus source without currency is archived only as excluded private evidence",()=>{
 assert.deepEqual(pneusPrivateHeader(leanHeader),{sourceCurrencyExplicit:false});
 const [row]=preparePneusPrivateBatch("15236","26513",leanHeader,[privateRow]);
 assert.equal(row.status,"excluded");
 assert.equal(row.currency,"");
 assert.ok(row.reasons.includes("explicit_currency_missing"));
 assert.equal(row.metadata.source_currency_explicit,false);
 assert.equal(row.metadata.price_observation_kind,"private_unverified_currency");
 assert.equal(row.metadata.tyre_fitment_verified,false);
 assert.equal(row.metadata.release_approved,false);
 assert.equal(row.metadata.canonical_category_approved,false);
 const code=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
 assert.match(code,/preparePneusUkGbpBatch\(PNEUS_ADVERTISER_ID,PNEUS_FEED_ID,header,batch\)/);
 assert.match(code,/pneusNormalizationVersion\(run.filename,job.snapshot_sha256\)/);
 assert.match(code,/version==="gbp_v2"\?preparePneusUkGbpBatch:preparePneusPrivateBatch/);
 assert.match(code,/no_publication:true/);
});
test("Pneus exact advertiser and explicit currency cannot be forged",()=>{
 const withCurrency=[...leanHeader,"currency"];
 const [verified]=preparePneusPrivateBatch("15236","26513",withCurrency,[[...privateRow,"GBP"]]);
 assert.equal(verified.currency,"GBP");
 assert.equal(verified.metadata.source_currency_explicit,true);
 const [notGbp]=preparePneusPrivateBatch("15236","26513",withCurrency,[[...privateRow,"EUR"]]);
 assert.equal(notGbp.status,"excluded");
 assert.ok(notGbp.reasons.includes("unexpected_currency"));
 assert.throws(()=>preparePneusPrivateBatch("12715","26513",leanHeader,[privateRow]),/pneus_exact_feed_required/);
 assert.throws(()=>preparePneusPrivateBatch("15236","26513",leanHeader,[[...privateRow.slice(0,1),"bad","title","80",privateRow[4],"1"]].map(r=>r.map((v,i)=>i===0?"9999":v))),/Cross-advertiser/);
 assert.throws(()=>pneusPrivateHeader(["merchant_id","merchant_id",...leanHeader.slice(2)]),/pneus_invalid_column_layout/);
});

test("new exact UK feed defaults omitted and blank currency to GBP without publishing",()=>{
 for(const [header,cells] of [[leanHeader,privateRow],[[...leanHeader,"currency"],[...privateRow,""]]]){
  const [row]=preparePneusUkGbpBatch("15236","26513",header,[cells]);
  assert.equal(row.currency,"GBP");
  assert.equal(row.status,"review");
  assert.equal(row.price,"89.99");
  assert.equal(row.metadata.source_currency_explicit,false);
  assert.equal(row.metadata.currency_source,"pneus_uk_programme_gbp_private_only");
  assert.equal(row.metadata.source_image_rights_confirmed,false);
  assert.equal(row.metadata.release_approved,false);
  assert.equal(row.metadata.tyre_fitment_verified,false);
 }
});
test("GBP v2 preserves explicit currencies and rejects unrelated feeds",()=>{
 const header=[...leanHeader,"currency"];
 const [gbp,eur]=preparePneusUkGbpBatch("15236","26513",header,[[...privateRow,"GBP"],[...privateRow.slice(0,1),"other-sku",...privateRow.slice(2),"EUR"]]);
 assert.equal(gbp.metadata.source_currency_explicit,true);
 assert.equal(eur.currency,"EUR");
 assert.equal(eur.status,"excluded");
 assert.ok(eur.reasons.includes("unexpected_currency"));
 assert.throws(()=>preparePneusUkGbpBatch("15236","26514",leanHeader,[privateRow]),/pneus_exact_feed_required/);
 assert.equal(preparePneusPrivateBatch("15236","26513",leanHeader,[privateRow])[0].currency,"");
});

test("snapshot version identity rejects unknown filenames and mismatched digests",()=>{
 const digest="a".repeat(64),suffix=digest.slice(0,32)+".csv.gz";
 assert.equal(pneusNormalizationVersion("GENAWIN__26513__PNEUS_AUTO_"+suffix,digest),"legacy");
 assert.equal(pneusNormalizationVersion("GENAWIN__26513__PNEUS_GBP_V2_"+suffix,digest),"gbp_v2");
 assert.throws(()=>pneusNormalizationVersion("GENAWIN__26513__PNEUS_GBP_V2_"+suffix,"b".repeat(64)));
 assert.throws(()=>pneusNormalizationVersion("unknown",digest));
});

test("versioned staging allows legacy reprocessing and reuses GBP v2",()=>{
 const legacy={id:"old",state:"completed",version:"legacy"};
 const current={id:"new",state:"completed",version:"gbp_v2"};
 assert.deepEqual(pneusSnapshotDisposition([]),{action:"stage",reprocessing:false});
 assert.deepEqual(pneusSnapshotDisposition([legacy]),{action:"stage",reprocessing:true});
 assert.deepEqual(pneusSnapshotDisposition([legacy,current]),{action:"reuse",jobId:"new",state:"completed"});
 assert.throws(()=>pneusSnapshotDisposition([current,{...current,id:"duplicate"}]));
 const code=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
 assert.match(code,/pneusSnapshotDisposition\(versions\)/);
 assert.match(code,/db\.rpc\("stage_pneus_gbp_snapshot"/);
 assert.match(code,/version!==job\.normalization_version/);
 assert.doesNotMatch(code,/\.insert\(/);
});

test("Pneus snapshot diagnostics distinguish explicit GBP from inferred private GBP even on reuse",()=>{
 const code=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
 assert.ok(code.includes('x.status==="review"&&x.metadata.source_currency_explicit===true&&x.currency==="GBP"'));
 assert.ok(code.includes('x.status==="review"&&x.metadata.source_currency_explicit===false&&x.currency==="GBP"'));
 assert.equal(code.split("explicit_gbp_rows:stats.explicitGbpRows").length-1,2);
 const gateway=readFileSync("app/api/control-centre/awin-run-now/route.ts","utf8");
 assert.ok(gateway.includes('"explicit_gbp_rows","inferred_gbp_rows"'));
});

test("Pneus storage pause preserves pending jobs but blocks new downloads and staging",()=>{
 const code=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
 const resume=code.indexOf("await processSnapshot(db,job,started)");
 const pause=code.indexOf('process.env.PNEUS_NEW_SNAPSHOT_CAPTURE_PAUSED==="true"');
 const capture=code.indexOf("await stageSnapshot(db,key,publisher)");
 assert.ok(resume>=0&&pause>resume&&capture>pause);
 assert.ok(code.includes('status:"pneus_new_capture_paused",private_only:true,no_publication:true,no_product_downloads:true'));
 const recorder=readFileSync("lib/awin/private-cron-outcome.ts","utf8");
 assert.ok(recorder.includes('if(status==="pneus_new_capture_paused")return {state:"disabled",code:status}'));
});

test("compact pilot is opt-in, exact completed journal bound and cannot fall back to full capture",()=>{
 const s=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
 const resume=s.indexOf("await processSnapshot(db,job,started)"),pilot=s.indexOf('process.env.PNEUS_COMPACT_REPLAY_ENABLED==="true"'),capture=s.indexOf("await stageSnapshot(db,key,publisher)");
 assert.ok(resume>=0&&pilot>resume&&capture>pilot);
 assert.ok(s.includes('process.env.PNEUS_NEW_SNAPSHOT_CAPTURE_PAUSED!=="true"'));
 assert.ok(s.includes('process.env.PNEUS_COMPACT_REPLAY_JOB_ID??""'));
 assert.ok(s.includes('.eq("feed_id",PNEUS_FEED_ID).eq("state","completed").maybeSingle()'));
 assert.ok(s.includes('session.committed_count!==j.validated_total'));
 assert.ok(s.includes('pneusNormalizationVersion(run.filename,j.snapshot_sha256)!==j.normalization_version'));
 assert.ok(s.includes('resumePneusCompactSnapshot({'));
 assert.ok(s.includes('createPneusCompactDbTransport(db)'));
 assert.ok(s.includes('retention_authorized:false,no_product_downloads:true'));
});
