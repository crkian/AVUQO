import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const topology=read("scripts/ebay-live-offer-fk-topology-readonly.sql");
const replay=read("scripts/test-ebay-nine-only-production-schema-dump.sh");
const nullSet=["analytics_events","attribution_events","user_feedback","watch_events"];
const cascading=["availability","awin_offer_release_reviews","awin_release_audit",
 "click_events","deal_scores","ebay_account_item_links","price_history",
 "promotion_candidates","published_deals"];

test("Read-only live contract pins all thirteen exact named FK relationships",()=>{
 for(const [tables,code] of [[nullSet,"n"],[cascading,"c"],[["awin_shopping_release_reviews"],"r"]]){
  for(const table of tables){
   assert.ok(topology.includes("('"+table+"'::text,'"+table+"_offer_id_fkey'::text,'"+code+"'::\"char\")"),table);
  }
 }
 assert.equal(nullSet.length,4);
 assert.equal(cascading.length,9);
 assert.equal((topology.match(/_offer_id_fkey'::text/g)||[]).length,14);
 for(const invariant of ["count(*)=14","c.convalidated","not a.condeferrable",
 "not a.condeferred","a.child_column='offer_id'","a.parent_column='id'",
 "a.conkey=array[a.child_attnum]","a.confkey=array[a.parent_attnum]"]){
  assert.ok(topology.includes(invariant),invariant);
 }
 assert.match(topology,/'production_install_authorised',\s*false/);
});
test("Production schema-only runner fails closed before touching a database",()=>{
 for(const term of [
 'id -un','PGHOST','PGDATABASE','PGHOSTADDR','DATABASE_URL',
 'SUPABASE_DB_URL','PGPASSWORD','PGSERVICE','PGSERVICEFILE',
 'AVUQO_EBAY_SCHEMA_ONLY_DUMP','! -L "$dump"','pg_restore --list',
 'TABLE DATA','MATERIALIZED VIEW DATA','created=false',
 'createdb -h /var/run/postgresql','dropdb -h /var/run/postgresql',
 'pg_restore --schema-only --exit-on-error --single-transaction',
 '--no-owner --no-privileges',
 'scripts/ebay-seven-foundation-body-hash-readonly.sql',
 '14|9|4|1|t','ON_ERROR_STOP=1 -1','ebay_receipt_queue_ready',
 'ebay_offer_02_unreviewed_cascade_gate',
 'EBAY_PRODUCTION_SCHEMA_ONLY_NINE_REPLAY_PASS'
 ]) assert.ok(replay.includes(term),term);
 assert.doesNotMatch(replay,/https?:\/\/|docker|curl|supabase\s+db\s+push/i);
 assert.doesNotMatch(replay,/--clean|--create|--disable-triggers/);
});
test("No production mutations or customer-row scans exist in topology check",()=>{
 const sql=topology.replace(/--[^\n]*/g,"");
 assert.doesNotMatch(sql,/\b(?:insert\s+into|update\s+public\.|delete\s+from|alter\s+table|truncate\s+|grant\s+|revoke\s+|drop\s+table)/i);
 assert.doesNotMatch(sql,/from\s+public\.(?:ebay_deletion_receipts|ebay_account_item_links)/i);
});

test("portable production definition gate precedes migration replay",()=>{
 const sql=read("scripts/ebay-scoped-definition-portable-readonly.sql");
 const baseline=read("tests/fixtures/ebay-production-portable-fingerprints-2026-12-10.tsv").trim().split("\n");
 assert.equal(baseline.length,20);
 assert.equal(new Set(baseline.map(row=>row.split("|")[0])).size,20);
 for(const row of baseline)assert.match(row,/^[a-z_]+\|[0-9]+\|[a-f0-9]{32}$/);
 assert.match(sql,/pg_get_userbyid\(role_oid\)/);
 assert.doesNotMatch(sql,/p\.polroles::text/);
 assert.match(replay,/search_path=pg_catalog -c default_transaction_read_only=on/);
 assert.ok(replay.indexOf("EBAY_PORTABLE_DEFINITION_BASELINE_MATCH")<replay.indexOf('mapfile -t nine'));
 assert.match(replay,/FAIL: restored scoped definitions differ/);
});
