import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const body=s=>s.split("AS $function$")[1].split("$function$")[0];
const md5=s=>createHash("md5").update(s).digest("hex");
test("chronological retail conversion migration replay matches installed baseline and guarded successor",()=>{
 const prior=read("supabase/migrations/20261202223000_expanded_retail_conversion_queue.sql");
 const fixture=read("tests/fixtures/retail-conversion-baseline.sql");
 const next=read("supabase/migrations/20261209213258_retail_conversion_optimisation_guarded.sql");
 assert.equal(body(prior),body(fixture));
 assert.equal(md5(body(prior)),"e953e702fb8379880f6ddac449202f03");
 assert.equal(md5(body(next)),"0a36c86082d4e1396727015b8a5540a7");
 assert.match(next,/e953e702fb8379880f6ddac449202f03/);
 assert.match(prior,/grant execute on function public.next_awin_catalogue_conversion\(integer,integer\) to service_role/);
});
