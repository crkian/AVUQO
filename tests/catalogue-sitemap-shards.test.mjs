import test from 'node:test';
import assert from 'node:assert/strict';
import * as shards from '../lib/products/catalogue-sitemap-shards.ts';

test('retailer shard continues beyond first page and deduplicates eligible canonical slugs',async()=>{
 const seen=[];
 const result=await shards.collectCatalogueShard('tooled-up',async(merchant,page)=>{
  seen.push([merchant,page]);
  return page===1?{enabled:true,hasNext:true,offers:[{slug:'first-product'},{slug:'shared-product'}]}:{enabled:true,hasNext:false,offers:[{slug:'shared-product'},{slug:'second-page-product'},{slug:'../bad'}]};
 });
 assert.deepEqual(seen,[['tooled-up',1],['tooled-up',2]]);
 assert.deepEqual(result,['first-product','shared-product','second-page-product']);
});
test('shard stops on unavailable reader without inventing inventory',async()=>{
 let calls=0;
 const result=await shards.collectCatalogueShard('tooled-up',async()=>{calls++;return {enabled:false,hasNext:true,offers:[{slug:'unverified-product'}]}});
 assert.deepEqual(result,[]);assert.equal(calls,1);
});
test('per-retailer shard is bounded even when more candidates exist',async()=>{
 let calls=0;
 await shards.collectCatalogueShard('tooled-up',async()=>{calls++;return {enabled:true,hasNext:true,offers:[]}});
 assert.equal(calls,4);
});
