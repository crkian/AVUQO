import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const worker=readFileSync("app/api/internal/awin-portfolio-private-rotation/route.ts","utf8");
const owner=readFileSync("app/api/control-centre/awin-run-now/route.ts","utf8");
const ui=readFileSync("app/control-centre/awin-feed-updates/OwnerAwinRunNow.tsx","utf8");
const cron=JSON.parse(readFileSync("vercel.json","utf8"));
test("scheduled private cohort only selects observed accepted physical retail feeds",()=>{
 assert.match(worker,/process\.env\.CRON_SECRET/);
 assert.match(worker,/authorization/);
 assert.match(worker,/\.from\("affiliate_programs"\)/);
 assert.match(worker,/membership_status==="accepted"/);
 assert.match(worker,/\.from\("awin_feed_update_observations"\)/);
 assert.match(worker,/freshCutoff=now-48\*3600_000/);
 assert.match(worker,/\.find\(o=>o\.advertiser_id===pair\.advertiser&&o\.feed_id===pair\.feed\)/);
 assert.match(worker,/Number\.isSafeInteger\(Number\(observed\.listed_products\)\)/);
 assert.match(worker,/Number\(observed\.listed_products\)<1\|\|Number\(observed\.listed_products\)>retailFeedRowLimit\(pair.advertiser,pair.feed\)/);
 assert.match(worker,/AWIN_LUSH_LARGE_FEED_ENABLED/);
 assert.match(worker,/process\.env\.AWIN_AUTO_IMPORT_ENABLED!=="true"/);
 assert.match(worker,/\.order\("observed_at",\{ascending:false\}\)/);
 for(const pair of ["101445","77952","45747","736","31539"])assert.ok(worker.includes(pair));
 for(const restricted of ["12715","15236","3496","128157","118401"])
  assert.doesNotMatch(worker,new RegExp('advertiser:"'+restricted+'"'));
 assert.match(worker,/const pausedMode=source\.status==="paused"&&source\.sync_enabled===false/);
 assert.match(worker,/const activeMode=source\.status==="active"&&source\.sync_enabled===true/);
 assert.match(worker,/!pausedMode&&!activeMode/);
 assert.match(worker,/source\.credential_status==="ready"/);
 assert.match(worker,/global_emergency_stop/);
 assert.match(worker,/source_ingestion/);
});
test("rotator delegates to strict existing importer and cannot claim first publication",()=>{
 assert.match(worker,/POST as runPrivateImport/);
 assert.match(worker,/url\.searchParams\.set\("mode",preflightOnly\?"preflight":"stage"\)/);
 assert.match(worker,/runPrivateImport\(new NextRequest/);
 assert.match(worker,/selectPortfolioFeed\(available,attempts\?\?\[\],offset\)/);
 assert.match(worker,/\.from\("awin_private_cron_attempts"\)/);
 assert.match(worker,/\.eq\("id",attemptId\)\s*\.eq\("state","started"\)/);
 assert.match(worker,/offsetString!==null/);
 assert.match(worker,/Invalid rotation offset/);
 assert.match(worker,/private_only:true,no_publication:true/);
 assert.doesNotMatch(worker,/\.from\("offers"\)|\.from\("published_deals"\)/);
 assert.match(worker,/result\.ok&&activeMode&&safeStatus\(canonical\.status\)==="canonical_held"/);
 assert.match(worker,/await autoReleaseEligibleAwinOffers\(db,5\)/);
});
test("existing owner-protected Run Now can invoke rotation without accepting raw signed feed URLs",()=>{
 assert.match(owner,/isPortfolio=task==="portfolio_stage_next"/);
 assert.match(owner,/return sanitized\(runPortfolioRotation/);
 assert.match(owner,/role\?\.role!=="owner"/);
 assert.match(owner,/Same origin required/);
 assert.match(ui,/Try another accepted retail feed/);
 assert.match(ui,/setRotationStep\(v=>\(v\+1\)%12\)/);
 assert.match(owner,/url\.searchParams\.set\("offset",String\(step\)\)/);
 assert.match(owner,/Number\.isSafeInteger\(step\)/);
 assert.match(ui,/advertiser .* \/ feed /);
 assert.match(ui,/private-only-/);
 assert.match(ui,/control-centre\/tyres/);
 assert.ok(cron.crons.some(x=>x.path==="/api/internal/awin-portfolio-private-rotation"&&x.schedule==="53 10 * * *"));
});

test("HTTP 422 private import failures retain safe machine-readable reasons for owners",()=>{
 assert.match(worker,/reason:importerReason/);
 assert.match(worker,/importer_error:safeError/);
 assert.match(worker,/diagnostic_stage:safeStatus\(body\.diagnostic_stage\)/);
 assert.match(worker,/column_names:safeColumnNames/);
 assert.match(owner,/importer_error/);
 assert.match(ui,/o\.importer_error/);
 assert.doesNotMatch(worker,/return reply\(\{.*signed_url/);
});

test("failed private stage discloses only vetted header names and true parsed row count to owner",()=>{
 const importer=readFileSync("app/api/internal/awin-auto-import/route.ts","utf8");
 assert.match(importer,/const safeHeaderNames=header\?header\.slice\(0,120\)/);
 assert.match(importer,/column_names:safeHeaderNames/);
 assert.match(importer,/diagnostic_stage:parseStage/);
 assert.match(importer,/parsed_rows:rows\.length/);
 assert.match(importer,/no_database_writes:true,no_publication:true/);
 assert.doesNotMatch(importer,/safeHeaderNames=preflight&&header/);
});

test("resumable rotation preserves progress and owner can select both Craft Buddy feeds",()=>{
 assert.ok(worker.includes('result.status===202&&body.status==="private_import_resumable"?"private_rotation_resumable"'));
 assert.ok(worker.includes("saved_records:safeCount(body.saved_records"));
 assert.ok(owner.includes('craftbuddy_standard:["45747","109997"]'));
 assert.ok(ui.includes('["craftbuddy_standard","Craft Buddy · Awin standard"]'));
 const outcome=readFileSync("lib/awin/private-cron-outcome.ts","utf8");
 assert.ok(outcome.includes('"private_rotation_resumable"'));
 assert.ok(outcome.includes('"google_retail_feed_identity_mismatch"'));
});

test("owner compact measurement stays on exact allowlisted read-only preflight",()=>{
 assert.match(owner,/const isCompact=!!pair&&action==="compact"/);
 assert.match(owner,/url\.searchParams\.set\("mode",isCompact\?"preflight":action!\)/);
 assert.match(owner,/if\(isCompact\)url\.searchParams\.set\("compact_measurement","1"\)/);
 assert.match(owner,/r\.ok&&src\.no_database_writes===true&&src\.no_publication===true/);
 assert.match(owner,/m\.exact_reconstruction===true&&m\.no_database_writes===true&&m\.retention_authorized===false/);
 assert.match(owner,/safe\.compact_physical_storage_verified=false/);
 assert.match(ui,/\["preflight","compact","stage"\]/);
 assert.match(ui,/!task\.endsWith\("_compact"\)/);
 assert.match(ui,/not physical storage savings/);
});


test("compressed feed failure is categorical and arbitrary provider text is rejected",async()=>{
 const {safePrivateCronOutcome}=await import("../lib/awin/private-cron-outcome.ts");
 assert.match(worker, /"Unsupported or oversized compressed feed":"compressed_feed_invalid_or_oversized"/);
 const body={status:"private_rotation_failed",importer_error:"compressed_feed_invalid_or_oversized"};
 assert.deepEqual(safePrivateCronOutcome(422,body),{state:"rejected",code:"portfolio_compressed_feed_invalid_or_oversized"});
 assert.deepEqual(safePrivateCronOutcome(422,{...body,importer_error:"arbitrary supplier text"}),{state:"rejected",code:"portfolio_import_failed"});
 assert.deepEqual(safePrivateCronOutcome(422,{...body,reason:"arbitrary supplier text"}),{state:"rejected",code:"portfolio_compressed_feed_invalid_or_oversized"});
});

 test("disabled Lush feed takes bounded preflight branch before canonical publication",async()=>{
 const {safePrivateCronOutcome}=await import("../lib/awin/private-cron-outcome.ts");
 assert.match(worker,/const preflightOnly=selected\.advertiser==="130141"&&selected\.feed==="F4553"&&process\.env\.AWIN_LUSH_LARGE_FEED_ENABLED!=="true"/);
 const start=worker.indexOf(" if(preflightOnly){"),end=worker.indexOf(" const canonical=",start);
 assert.ok(start>0&&end>start);const block=worker.slice(start,end);
 assert.ok(block.includes('body.status==="preflight_passed"'));
 assert.ok(block.includes('body.advertiser_id===selected.advertiser&&body.feed_id===selected.feed'));
 assert.ok(block.includes('body.no_database_writes===true&&body.no_publication===true'));
 assert.ok(block.includes('Number.isSafeInteger(count)&&count>0&&count<=limit'));
 assert.ok(block.includes('no_product_writes:true'));
 assert.ok(block.includes('passed?200:422'));
 assert.doesNotMatch(block,/autoReleaseEligibleAwinOffers|canonical_accepted|live_verified_rows/);
 assert.deepEqual(safePrivateCronOutcome(200,{status:"retail_capacity_preflight_passed"}),{state:"completed",code:"retail_capacity_preflight_passed"});
 assert.deepEqual(safePrivateCronOutcome(422,{status:"retail_capacity_preflight_failed"}),{state:"rejected",code:"retail_capacity_preflight_failed"});
 });

 test("Rit retries only exact feed after a validation failure, then stages after a pass",async()=>{
 const {needsRitCapacityPreflight}=await import("../lib/awin/portfolio-feed-order.ts");
 const rit={advertiser:"131305",feed:"F5200"};
 const failed={advertiser_id:"131305",feed_id:"F5200",started_at:"2026-12-12T20:20:06Z",outcome_code:"portfolio_import_validation_or_provider_failure"};
 assert.equal(needsRitCapacityPreflight(rit,[]),true);
 assert.equal(needsRitCapacityPreflight(rit,[failed]),true);
 assert.equal(needsRitCapacityPreflight(rit,[{...failed,outcome_code:"retail_capacity_preflight_failed"}]),true);
 assert.equal(needsRitCapacityPreflight(rit,[{...failed,outcome_code:"portfolio_no_live_verified_rows"}]),true);
 for(const outcome_code of ["retail_capacity_preflight_passed","private_rotation_checked","private_rotation_resumable"])
  assert.equal(needsRitCapacityPreflight(rit,[failed,{...failed,started_at:"2026-12-12T22:20:06Z",outcome_code}]),false);
 assert.equal(needsRitCapacityPreflight({advertiser:"131305",feed:"other"},[failed]),false);
 assert.equal(needsRitCapacityPreflight({advertiser:"130141",feed:"F4553"},[failed]),false);
 assert.match(worker,/needsRitCapacityPreflight\(selected,attempts\)/);
 });
 test("Pneus journal requires exact parity and explicit read-only evidence",async()=>{
 const {safePrivateCronOutcome}=await import("../lib/awin/private-cron-outcome.ts");
 const pass={status:"pneus_compact_measurement_passed",exactParity:true,no_product_row_writes:true,no_product_downloads:true,physical_storage_verified:false};
 assert.deepEqual(safePrivateCronOutcome(200,pass),{state:"completed",code:"pneus_compact_measurement_passed"});
 for(const change of [{exactParity:false},{no_product_row_writes:false},{no_product_downloads:false},{physical_storage_verified:true}])assert.deepEqual(safePrivateCronOutcome(200,{...pass,...change}),{state:"rejected",code:"pneus_compact_measurement_unverified"});
 assert.deepEqual(safePrivateCronOutcome(503,pass),{state:"rejected",code:"pneus_compact_measurement_unverified"});
 assert.deepEqual(safePrivateCronOutcome(200,{status:"pneus_compact_measurement_mismatch"}),{state:"rejected",code:"pneus_compact_measurement_mismatch"});
 });

 test("Rit expanded limit is exact and decode failures remain bounded categorical retries",async()=>{
 const {ritExpandedFeedLimit,retailFeedRowLimit}=await import("../lib/awin/retail-feed-capacity.mjs");
 const {safePrivateCronOutcome}=await import("../lib/awin/private-cron-outcome.ts");
 const {needsRitCapacityPreflight}=await import("../lib/awin/portfolio-feed-order.ts");
 assert.equal(ritExpandedFeedLimit("131305","F5200"),32_000_000);
 assert.equal(retailFeedRowLimit("131305","F5200"),7500);
 for(const pair of [["130141","F4553"],["131305","other"],["other","F5200"]])assert.equal(ritExpandedFeedLimit(...pair),null);
 const importer=readFileSync("app/api/internal/awin-auto-import/route.ts","utf8");
 assert.match(importer,/boundedResponse\(fetched,largeLush\?12_000_000:MAX_COMPRESSED\)/);
 assert.match(importer,/maxOutputLength:expandedLimit/);
 assert.match(importer,/plain\.length>expandedLimit/);
 assert.match(importer,/TextDecoder\("utf-8",\{fatal:true\}\)/);
 for(const kind of ["expanded_size_limit","invalid_compression","invalid_utf8"]){
  const pre=safePrivateCronOutcome(422,{status:"retail_capacity_preflight_failed",failure_kind:kind});
  assert.deepEqual(pre,{state:"rejected",code:"retail_capacity_preflight_"+kind});
  const staged=safePrivateCronOutcome(422,{status:"private_rotation_failed",importer_error:"compressed_feed_invalid_or_oversized",failure_kind:kind});
  assert.deepEqual(staged,{state:"rejected",code:"portfolio_compressed_feed_"+kind});
  for(const outcome_code of [pre.code,staged.code])assert.equal(needsRitCapacityPreflight({advertiser:"131305",feed:"F5200"},[{advertiser_id:"131305",feed_id:"F5200",started_at:"2026-12-13T20:00:06Z",outcome_code}]),true);
 }
 assert.deepEqual(safePrivateCronOutcome(422,{status:"retail_capacity_preflight_failed",failure_kind:"arbitrary supplier text"}),{state:"rejected",code:"retail_capacity_preflight_failed"});
 });

 test("Pneus replay diagnostics preserve fixed failure categories without arbitrary error text",async()=>{
 const {safePrivateCronOutcome}=await import("../lib/awin/private-cron-outcome.ts");
 const route=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
 for(const reason of ["snapshot_bucket_not_private","compact_replay_identity_mismatch","invalid_shadow_input","invalid_shadow_normalization_version","shadow_digest_mismatch","shadow_duplicate_normalized_sku","shadow_count_mismatch","shadow_private_gate_failed","unsupported_shadow_value","shadow_hash_collision","invalid_shadow_manifest","shadow_sku_missing","shadow_payload_mismatch","shadow_exclusion_count_mismatch","shadow_compact_manifest_mismatch","compact_replay_archive_read_failed","compact_replay_reconstruct_failed","compact_replay_metrics_failed"]){
  assert.ok(route.includes(JSON.stringify(reason)));
  assert.deepEqual(safePrivateCronOutcome(503,{error:"private_pneus_import_unavailable",diagnostic_stage:"compact_replay",reason}),{state:"rejected",code:"pneus_"+reason});
 }
 assert.deepEqual(safePrivateCronOutcome(503,{error:"private_pneus_import_unavailable",diagnostic_stage:"compact_replay",reason:"untrusted supplier details"}),{state:"rejected",code:"pneus_compact_replay_failed"});
 });

 test("Pneus closed window and existing capture pause both journal disabled",async()=>{
 const {safePrivateCronOutcome}=await import("../lib/awin/private-cron-outcome.ts");
 for(const status of ["pneus_new_capture_paused","pneus_measurement_window_closed"])
  assert.deepEqual(safePrivateCronOutcome(200,{status}),{state:"disabled",code:status});
 });

test("expanding retailer cross-snapshot history prioritises unseen exact SKUs without changing other feeds",async()=>{
 const {runInNewContext}=await import("node:vm");
 const importer=readFileSync("app/api/internal/awin-auto-import/route.ts","utf8");
 const start=importer.indexOf(" // For the two expanding retailers");
 const end=importer.indexOf(" const now=new Date().toISOString();",start);
 assert.ok(start>=0&&end>start);
 const block=importer.slice(start,end).replace("new Set<string>()","new Set()").replace("pending.shift()!","pending.shift()").replace("pending:string[][]","pending").replace("batch:string[]","batch");
 async function exercise(advertiser,feed,history,error=null,allowed=true){
  const calls=[];
  const eligibleRows=[{merchant_product_id:"a"},{merchant_product_id:"b"},{merchant_product_id:"c"}];
  const query={select(){return this},eq(k,v){calls.push([k,v]);return this},is(){return this},in(k,v){calls.push([k,[...v]]);return this},async limit(){return {data:typeof history==="function"?history(calls.filter(([k])=>k==="merchant_product_id").at(-1)[1]):history,error}}};
  const result=await runInNewContext("(async()=>{"+block+";return eligibleRows.map(r=>r.merchant_product_id)})()",{advertiser,feed,eligibleRows,db:{from(){return query}},privateStagingAllowed:async()=>allowed,verificationTimeAvailable:()=>true});
  return {result:[...result],calls};
 }
 for(const pair of [["131305","F5200"],["130141","F4553"]]){
  const r=await exercise(...pair,[{merchant_product_id:"a"},{merchant_product_id:"c"}]);
  assert.deepEqual(r.result,["b","a","c"]);
  assert.ok(r.calls.some(([k,v])=>k==="metadata->>feed_id"&&v===pair[1]));
  await assert.rejects(exercise(...pair,null,{code:"57014"}),/coverage_history_unavailable/);
  await assert.rejects(exercise(...pair,Array(1000).fill({merchant_product_id:"a"})),/coverage_history_unavailable/);
  const split=await exercise(...pair,batch=>batch.includes("a")?Array(1000).fill({merchant_product_id:"a"}):[]);
  assert.deepEqual(split.result,["b","c","a"]);
  assert.deepEqual((await exercise(...pair,[],null,false)).result,[]);
 }
 const other=await exercise("131305","other",[]);
 assert.deepEqual(other.result,["a","b","c"]);assert.deepEqual(other.calls,[]);
});

test("Pneus historical count and page transport errors remain distinct and categorical",async()=>{
 const {safePrivateCronOutcome}=await import("../lib/awin/private-cron-outcome.ts");
 const route=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
 for(const reason of ["compact_replay_count_read_failed","compact_replay_page_read_failed","compact_replay_page_count_mismatch"]){
  assert.ok(route.includes('throw Error("'+reason+'")'));
  assert.deepEqual(safePrivateCronOutcome(503,{error:"private_pneus_import_unavailable",diagnostic_stage:"compact_replay",reason}),{state:"rejected",code:"pneus_"+reason});
 }
 const block=route.slice(route.indexOf("const historical=async function*"),route.indexOf("const measured=await assessPneusArchiveParity"));
 assert.match(block,/\.order\("merchant_product_id",\{ascending:true\}\)\.limit\(250\)/);
 assert.match(block,/\.gt\("merchant_product_id",lastSku\)/);
 assert.match(block,/data.length!==Math.min\(250,j.validated_total-offset\)/);
 assert.match(block,/await authorize\(\)/);
 assert.doesNotMatch(block,/\.range\(/);
});

 test("verification budget counts successful distinct SKUs",()=>{
 const route=readFileSync("app/api/internal/awin-auto-import/route.ts","utf8");
 assert.match(route,/successfulSkus\.has\(old\.merchant_product_id\)/);
 assert.match(route,/if\(changed\?\.id\)\{successfulSkus\.add\(old\.merchant_product_id\);verifiedSkus\.push\(old\.merchant_product_id\);\}/);
 assert.match(route,/historyQueries>48/);
 });

 test("historical durable replay uses the same bounded admission window as measurement",()=>{
 const route=readFileSync("app/api/internal/awin-pneus-private-import/route.ts","utf8");
 const start=route.indexOf('if(process.env.PNEUS_COMPACT_REPLAY_ENABLED==="true"){');
 const end=route.indexOf("  // Independent storage circuit breaker",start);
 const gate=route.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(gate,/started<windowMs\|\|started>=windowMs\+15\*60_000/);
 assert.doesNotMatch(gate,/if\(process\.env\.PNEUS_COMPACT_REPLAY_MEASUREMENT_ONLY/);
 assert.ok(gate.indexOf("pneus_measurement_window_closed")<gate.indexOf("return response(await replayCompactArchive"));
 assert.match(route,/Date\.now\(\)<writeWindowEnd&&Date\.now\(\)-started<240_000&&await authorize\(\)&&Date\.now\(\)<writeWindowEnd/);
 });

 test("verification deadline reserves time for canonical staging",async()=>{
 const {awinVerificationTimeAvailable}=await import("../lib/awin/recheck-budget.ts");
 assert.equal(awinVerificationTimeAvailable(210000,149999),true);
 assert.equal(awinVerificationTimeAvailable(210000,150000),false);
 assert.equal(awinVerificationTimeAvailable(210000,210000),false);
 assert.equal(awinVerificationTimeAvailable(NaN,0),false);
 assert.equal(awinVerificationTimeAvailable(210000,NaN),false);
 const route=readFileSync("app/api/internal/awin-auto-import/route.ts","utf8");
 assert.match(route,/for\(let page=0;page<maxPages;page\+\+\)\{\s*if\(!verificationTimeAvailable\(\)\)return \[\]/);
 assert.match(route,/for\(const old of eligibleRows\)\{\s*if\(!verificationTimeAvailable\(\)\)break/);
 assert.match(route,/if\(!verificationTimeAvailable\(\)\)break;\s*const \{data:changed,error:updateError\}/);
 assert.equal((route.match(/currencySource,importDeadline\)/g)||[]).length,3);
 });
