import test from "node:test";
import assert from "node:assert/strict";
import {TYRE_BATCH_SIZE,TYRE_BATCHES_PER_RUN,tyreRecheckWindow} from "../lib/awin/tyre-recheck-window.mjs";
test("stable inventory traverses consecutive bounded groups without overlap",()=>{
 const count=31742,span=TYRE_BATCH_SIZE*TYRE_BATCHES_PER_RUN,groups=Math.ceil(count/span);
 const windows=Array.from({length:groups},(_,i)=>tyreRecheckWindow(count,i*900000));
 assert.equal(windows[0].start,0);
 for(let i=1;i<groups;i++)assert.equal(windows[i].start,windows[i-1].end);
 assert.ok(windows.at(-1).end>=count);
 assert.equal(tyreRecheckWindow(count,groups*900000).start,0);
 assert.equal(span,4800);
});
test("invalid inventory estimates fall back to a bounded window",()=>{
 for(const value of [0,-1,NaN,Infinity,100001,1.5])assert.deepEqual(tyreRecheckWindow(value,0),tyreRecheckWindow(31227,0));
 assert.throws(()=>tyreRecheckWindow(31742,NaN));
});
