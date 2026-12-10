import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const sql=readFileSync(new URL("../docs/sql/shopping_publication_checkpoint_candidate.sql",import.meta.url),"utf8");
test("checkpoint candidate retains unselected and locked eligible offers",()=>{
 assert.match(sql,/eligible as materialized/);
 assert.match(sql,/selected as materialized/);
 assert.match(sql,/limit batch_limit for update of locked_offer skip locked/);
 assert.match(sql,/where not exists\(select 1 from eligible e where e\.merchant_id=sl\.merchant_id\s+and not exists\(select 1 from selected chosen where chosen\.id=e\.id\)\)/);
 assert.match(sql,/6eb72484f973794dc3d33609766271c3/);
 assert.match(sql,/record_awin_shopping_owner_review/);
});
test("window advancement model retains capacity-excluded and locked work",()=>{
 const advance=(eligible,selected)=>eligible.every(id=>selected.includes(id));
 assert.equal(advance([1,2,3],[1,2]),false);
 assert.equal(advance([1,2,3],[1,3]),false);
 assert.equal(advance([1,2,3],[1,2,3]),true);
 assert.equal(advance([],[]),true);
});
