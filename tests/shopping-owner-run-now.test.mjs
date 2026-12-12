import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("owner shopping review delegates to existing guarded RPC with separate explicit confirmation",()=>{
 const owner=readFileSync("app/api/control-centre/awin-run-now/route.ts","utf8");
 const ui=readFileSync("app/control-centre/awin-feed-updates/OwnerAwinRunNow.tsx","utf8");
 const worker=readFileSync("app/api/internal/awin-shopping-auto-review/route.ts","utf8");
 assert.ok(owner.includes('isShoppingReview?"review-eligible-shopping"'));
 assert.ok(owner.includes('role?.role!=="owner"'));
 assert.ok(owner.includes("delete safe.no_publication"));
 assert.ok(ui.includes('body.confirm="review-eligible-shopping"'));
 assert.ok(ui.includes("may approve or renew public shopping offers"));
 assert.ok(worker.includes('rpc("auto_review_active_shopping"'));
 assert.ok(worker.includes("No batch overrides"));
});
