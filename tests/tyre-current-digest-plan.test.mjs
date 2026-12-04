import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const migration='supabase/migrations/20261130192249_tyre_current_digest_read_plan.sql';
const sql=readFileSync(migration,'utf8');
test('all three customer tyre readers bind the indexed digest before scanning supplier metadata',()=>{
 assert.equal((sql.match(/where f\.metadata->>'live_feed_digest'=\(select snapshot_sha256 from current_feed\)/g)||[]).length,3);
 assert.equal((sql.match(/cross join lateral jsonb_to_record\(/g)||[]).length,3);
 assert.doesNotMatch(sql,/join current_feed on/);
});
test('migration preserves service-only access and source freshness gates',()=>{
 assert.equal((sql.match(/observed_at>=now\(\)-interval '2 hours'/g)||[]).length,3);
 assert.equal((sql.match(/owner_attested_release_enabled/g)||[]).length,3);
 assert.equal((sql.match(/global_emergency_stop/g)||[]).length,3);
 assert.equal((sql.match(/grant execute on function public\.get_verified_tyres_uk_/gi)||[]).length,3);
 assert.equal((sql.match(/revoke all on function public\.get_verified_tyres_uk_/gi)||[]).length,3);
});
