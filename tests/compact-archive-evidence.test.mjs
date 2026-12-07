import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {canonicalPayload} from "../lib/feed-imports/compact-payload.mjs";
import {verifyCompactRowArchive} from "../lib/feed-imports/compact-archive-evidence.mjs";
const hash=b=>createHash("sha256").update(b).digest("hex");
const row={source_id:"source-a",id:"row-1",run_id:"run-1",source_record_id:"sku",raw_data:{feed_id:"89987"},normalized_data:{merchantExternalId:"496",description:null}};
function fixture(rows=[row]){const bytes=Buffer.from(rows.map(x=>canonicalPayload(x)+"\n").join(""));const digest=hash(bytes);return {bytes,manifest:{sourceId:"source-a",merchant:"496",feed:"89987",version:"lean-ingestion-v1",archiveDigest:digest,normalizedDigest:digest,expectedRows:rows.length,objectKey:"lean-ingestion-v1/source-a/496/89987/"+digest+".ndjson"}};}
test("exact archived bytes and scope verified without authorization",()=>{const {bytes,manifest}=fixture();const r=verifyCompactRowArchive(manifest,bytes);assert.equal(r.exactArchiveBytesVerified,true);assert.equal(r.production_write_authorized,false);assert.equal(r.retention_authorized,false);});
test("wrong archive, count, digest, scope or duplicate fails closed",()=>{const {bytes,manifest}=fixture();assert.throws(()=>verifyCompactRowArchive(manifest,Buffer.from("bad")),/binding_invalid/);assert.throws(()=>verifyCompactRowArchive({...manifest,expectedRows:2},bytes),/count_mismatch/);assert.throws(()=>verifyCompactRowArchive({...manifest,normalizedDigest:"a".repeat(64)},bytes),/normalized_digest_mismatch/);assert.throws(()=>verifyCompactRowArchive({...manifest,objectKey:"other"},bytes),/binding_invalid/);for(const rows of [[row,row],[{...row,source_id:"foreign"}]]){const x=fixture(rows);assert.throws(()=>verifyCompactRowArchive(x.manifest,x.bytes),/row_invalid/);}});
