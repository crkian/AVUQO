import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {retailFeedRowLimit as limit} from '../lib/awin/retail-feed-capacity.mjs';
test('exact identity and conservative default',()=>{
 assert.equal(limit('131305','F5200'),7500);
 assert.equal(limit('130141','F4553'),20000);
 for(const [a,f] of [['131305','F4553'],['130141','F5200'],['496','89987'],['131305','other']])assert.equal(limit(a,f),5000);
});
test('real importer and rotation share limit while preserving Lush gate',()=>{
 const imp=readFileSync('app/api/internal/awin-auto-import/route.ts','utf8'),rot=readFileSync('app/api/internal/awin-portfolio-private-rotation/route.ts','utf8');
 assert.match(imp,/rows.length>retailFeedRowLimit\(advertiser,feed\)/);
 assert.match(imp,/MAX_COMPRESSED=3_000_000,MAX_DECOMPRESSED=12_000_000;/);
 assert.match(rot,/retailFeedRowLimit\(pair.advertiser,pair.feed\)/);
 assert.equal(rot.match(/retailFeedRowLimit\(selected.advertiser,selected.feed\)/g).length,5);
 assert.match(rot,/if\(preflightOnly\)\{\s*const limit=retailFeedRowLimit\(selected.advertiser,selected.feed\)/);
 assert.match(rot,/Number\.isSafeInteger\(count\)&&count>0&&count<=limit/);
 assert.match(imp,/largeLush&&!preflight&&process\.env\.AWIN_LUSH_LARGE_FEED_ENABLED!=="true"/);
 for(const s of [imp,rot])assert.match(s,/AWIN_LUSH_LARGE_FEED_ENABLED/);
});
