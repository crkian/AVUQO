import test from "node:test";
import assert from "node:assert/strict";
import {compareCompactLifecycle} from "../lib/feed-imports/compact-lifecycle-cost.mjs";
const o={bucket:"private",key:"raw",storedDigest:"a".repeat(64),storedBytes:2000000};
const e={sameCohort:true,inventoryComplete:true,legacyDatabaseBytes:42549248,compactDatabaseBytes:10895360,legacyObjects:[o],compactObjects:[o,o]};
test("shared retained object counted once per scenario",()=>{const r=compareCompactLifecycle(e);assert.equal(r.legacyArchiveBytes,2000000);assert.equal(r.compactArchiveBytes,2000000);assert.equal(r.netSavedBytes,31653888);assert.equal(r.meetsProvisionalThreshold,true);assert.equal(r.retention_authorized,false);});
test("additional normalized archive can erase all DB savings",()=>{const r=compareCompactLifecycle({...e,compactObjects:[o,{...o,key:"normalized",storedBytes:40000000}]});assert.equal(r.meetsProvisionalThreshold,false);assert.ok(r.netSavedBytes<0);});
test("incomplete inventories and conflicting exact object identity rejected",()=>{assert.throws(()=>compareCompactLifecycle({...e,inventoryComplete:false}),/incomplete/);assert.throws(()=>compareCompactLifecycle({...e,compactObjects:[{...o,storedBytes:1}]}),/conflict/);});
