import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
const sql=readFileSync(new URL("../supabase/migrations/20261129120000_tyres_uk_audited_price_reconciliation.sql",import.meta.url),"utf8");
test("exact authenticated identity and current receipt remain mandatory",()=>{
 for(const token of ["current_authenticated_awin_full_download","interval '15 minutes'","publication_approved","membership_status","global_emergency_stop","f.title=fresh.title","f.currency='GBP'","f.metadata->>'feed_id'='93988'","tracking_link_verified","Duplicate tyre source identity","other.id<>f.id","Newer authenticated tyre receipt exists","for update of f"])assert.ok(sql.includes(token),token);
});
test("price update and private audit are atomic and preserve prior value",()=>{
 for(const token of ["price=fresh.price","f.price=fresh.previous_price","f.price as previous_price","insert into public.awin_tyre_private_price_changes","u.previous_price<>u.new_price","enable row level security","from public,anon,authenticated,service_role","grant execute on function public.recheck_tyres_uk_exact_private_batch","to service_role","tyre_vehicle_fitment_verified',false","tyre_installed_price_verified',false"])assert.ok(sql.includes(token),token);
 assert.doesNotMatch(sql,/f\.price=fresh\.price/);
});
