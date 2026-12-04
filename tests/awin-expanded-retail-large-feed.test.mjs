import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {normalizePilotAwinFeed} from "../lib/awin/pilot-feed-normalizer.ts";
test("Lush exact Google feed validates advertiser and explicit currency",()=>{
 const h=["advertiser_id","id","title","price","availability","aw_deep_link"];
 const r=["130141","SKU","Synthetic product","10.00 GBP","in_stock","https://www.awin1.com/pclick.php?m=130141&a=3135746&p=sku"];
 assert.deepEqual(normalizePilotAwinFeed("130141","F4553",h,[r]).rows,[r]);
 assert.throws(()=>normalizePilotAwinFeed("130141","F4553",h,[["131305",...r.slice(1)]]),/google_retail_advertiser_mismatch/);
});
test("large feed stays bounded and queue retains evidence gates",()=>{
 const s=readFileSync("app/api/internal/awin-auto-import/route.ts","utf8");
 for(const x of ["AWIN_LUSH_LARGE_FEED_ENABLED","largeLush?20_000:MAX_ROWS","private_import_resumable","append_general_awin_feed_chunk","privateStagingAllowed"])assert.ok(s.includes(x),x);
 const q=readFileSync("supabase/migrations/20261202223000_expanded_retail_conversion_queue.sql","utf8");
 for(const x of ["('131305','F5200',6)","('130141','F4553',7)","p_slot between 0 and 7","p_limit between 1 and 50","exact_authenticated_feed_digest_rechecked","publication_approved","source_image_rights_confirmed","to service_role"])assert.ok(q.includes(x),x);
});

test("all supported private imports share the request-start resume deadline",()=>{
 const s=readFileSync("app/api/internal/awin-auto-import/route.ts","utf8");
 assert.ok(s.indexOf("const importDeadline=Date.now()+210_000")<s.indexOf("await getInventory(key,publisher)"));
 assert.ok(!s.includes("largeLush&&Date.now()>importDeadline"));
 assert.ok(s.includes("private_import_budget_exhausted"));
 assert.equal(s.split('if(Date.now()>importDeadline)return reply({status:"private_import_resumable"').length-1,2);
});

test("Google projection cannot discard contradictory supplied feed identity",()=>{
 const h=["advertiser_id","id","title","price","availability","aw_deep_link","data_feed_id"];
 for(const [advertiser,feed] of [["130141","F4553"],["131305","F5200"],["45747","F1356"],["101445","F5142"]]){
  const r=[advertiser,"SKU","Synthetic product","10.00 GBP","in_stock","https://www.awin1.com/pclick.php?m="+advertiser+"&a=3135746&p=sku",feed];
  assert.equal(normalizePilotAwinFeed(advertiser,feed,h,[r]).rows.length,1);
  assert.throws(()=>normalizePilotAwinFeed(advertiser,feed,h,[[...r.slice(0,-1),"wrong"]]),/google_retail_feed_identity_mismatch/);
 }
});
