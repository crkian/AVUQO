import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("canonical candidate window is scoped to exact authenticated fresh feed rows before limiting",()=>{
 const s=readFileSync("lib/awin/private-live-canonical-stage.ts","utf8");
 assert.ok(s.includes('live_feed_digest:input.digest,feed_id:input.feed,live_feed_verification:"exact_authenticated_feed_digest_rechecked"'));
 assert.ok(s.includes('.gte("metadata->>live_feed_verified_at",new Date(Date.now()-15*60_000).toISOString())'));
 assert.ok(s.includes('query.order("metadata->>live_feed_verified_at",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:true}).limit(100)'));
 assert.ok(s.includes('toFreshVerifiedAwinRaw(r,input.advertiser,input.feed,input.digest,checked)'));
});

test("canonical candidate budget counts distinct eligible supplier SKUs",()=>{
 const s=readFileSync("lib/awin/private-live-canonical-stage.ts","utf8");
 assert.ok(s.includes("seenSku.has(candidate.sourceRecordId)"));
 assert.ok(s.indexOf("if(!candidate||seenSku.has")<s.indexOf("ready.push(candidate)"));
 assert.ok(s.includes("if(ready.length>=limit)break"));
});

test("conversion queue failures are categorised without exposing upstream details",()=>{
 const s=readFileSync("app/api/internal/awin-catalogue-conversion/route.ts","utf8");
 for(const code of ["conversion_queue_timeout","conversion_queue_permission_denied","conversion_queue_function_missing","conversion_queue_unavailable"])assert.ok(s.includes(code),code);
 assert.ok(s.includes('error.code==="57014"'));
 assert.ok(s.includes('error.code==="42501"'));
 assert.ok(s.includes('error.code==="PGRST202"'));
 assert.doesNotMatch(s,/error\.(message|details|hint)/);
 assert.ok(s.includes("outcome_code:status"));
});

test("expanded queue includes both supported Craft Buddy feeds without relaxing rights predicates",()=>{
 const s=readFileSync("supabase/migrations/20261202223000_expanded_retail_conversion_queue.sql","utf8");
 for(const pair of ["('45747','F1356',4)","('45747','109997',4)"])assert.ok(s.includes(pair));
 for(const gate of ["ap.metadata->>'publication_approved'='true'","f.metadata->>'source_image_rights_confirmed'='true'","f.metadata->>'live_feed_verification'='exact_authenticated_feed_digest_rechecked'","f.merchant_id<>'45747' or f.title !~* '(harry potter|disney|marvel|star wars)'"])assert.ok(s.includes(gate));
});
