import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const old=readFileSync(new URL('../supabase/migrations/20261128174201_tooled_up_exact_draft_shopping_admission.sql',import.meta.url),'utf8');
const candidate=readFileSync(new URL('../supabase/migrations/20261129160000_shopping_balanced_admission_capacity.sql',import.meta.url),'utf8');
test('only bounded scheduling allocation changes; all identity and publication gates preserved',()=>{
 assert.equal(candidate.replace(/^-- Candidate:[^\n]*\n/,old.split('\n')[0]+'\n').replace('greatest(1,p_limit/2)','greatest(1,(p_limit*2)/3)'),old);
});
test('balanced scheduling exhaustively preserves bounded work and unused renewal capacity',()=>{
 for(let n=1;n<=60;n++)for(let renew=0;renew<=60;renew++)for(let first=0;first<=60;first++){
 const r=Math.min(renew,n>1?Math.max(1,Math.floor(n/2)):n);
 const f=Math.min(first,n-r);
 const extra=Math.min(renew-r,n-r-f);
 assert.equal(r+f+extra,Math.min(n,renew+first));
 if(n>=2&&renew>=n&&first>=n)assert.ok(f>=Math.ceil(n/2));
 }
});
