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
