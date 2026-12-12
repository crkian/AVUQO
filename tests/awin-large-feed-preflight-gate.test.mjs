import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("large feed read-only preflight can run with writes disabled",()=>{
 const s=readFileSync("app/api/internal/awin-auto-import/route.ts","utf8");
 assert.ok(s.includes('if(largeLush&&!preflight&&process.env.AWIN_LUSH_LARGE_FEED_ENABLED!=="true")'));
 assert.ok(s.indexOf("if(preflight)return reply")<s.indexOf("const runFilename="));
 for(const key of ["preflight_review","preflight_excluded","preflight_evidence_candidates"])assert.ok(s.includes(key));
 assert.ok(s.includes('row.metadata.image_present===true'));
 assert.ok(s.includes('row.metadata.tracking_link_verified===true'));
 const gateway=readFileSync("app/api/control-centre/awin-run-now/route.ts","utf8");
 assert.ok(gateway.includes('"preflight_evidence_candidates"'));
});
