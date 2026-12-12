import test from 'node:test';import assert from 'node:assert/strict';import {readDeletionBody} from '../lib/ebay/bounded-deletion-body.mjs';
const enc=new TextEncoder();
function req(chunks,length){return {headers:new Headers(length===undefined?{}:{'content-length':length}),body:new ReadableStream({start(c){for(const chunk of chunks)c.enqueue(typeof chunk==='string'?enc.encode(chunk):chunk);c.close();}})};}
test('valid split JSON',async()=>assert.deepEqual(await readDeletionBody(req(['{"a":','1}'],'7')),{status:200,payload:{a:1}}));
test('missing length cannot bypass byte limit',async()=>assert.equal((await readDeletionBody(req(['12345','67890']),9)).status,413));
test('multibyte bytes not characters',async()=>assert.equal((await readDeletionBody(req(['"éé"']),5)).status,413));
test('split UTF8',async()=>{let b=enc.encode('"é"');assert.deepEqual(await readDeletionBody(req([b.slice(0,2),b.slice(2)])),{status:200,payload:'é'});});
test('invalid UTF8 rejected',async()=>assert.equal((await readDeletionBody(req([new Uint8Array([34,255,34])]))).status,400));
test('overdeclared limit rejected',async()=>assert.equal((await readDeletionBody(req(['{}'],'16385'))).status,413));
test('false length rejected',async()=>assert.equal((await readDeletionBody(req(['{}'],'1'))).status,400));
test('invalid JSON rejected',async()=>assert.equal((await readDeletionBody(req(['{']))).status,400));
test('invalid length rejected',async()=>assert.equal((await readDeletionBody(req(['{}'],'NaN'))).status,400));
test('exact byte boundary accepted',async()=>assert.equal((await readDeletionBody(req(['{}']),2)).status,200));
